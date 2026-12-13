// Searches written by the on-device language model (background app,
// app/elsewise_app/writer.py). Round 8/8b: the same sessions with searches
// written by a model hid among a real person's searches (AI judge J -0.06,
// held-out profile judge J 0.00) where template searches did not (0.95, 0.93).
//
// The extension keeps a small queue of written sessions per persona and
// interest. When a session is planned on that interest, a queued one is used;
// otherwise the template planner runs as before. The extension asks the app
// for more ahead of time, so nothing waits on the model. Pure functions.
// SPDX-License-Identifier: GPL-3.0-or-later

import { sampleQueryCount } from './behavior.js';
import { targetStyle } from './userStyle.js';
import { interestRamp, WORK, jobFor, AFTER } from './personas.js';
import { isBlocked } from './text.js';

const DAY = 24 * 60 * 60 * 1000;

export const WRITTEN = {
  perKey: 2, // written sessions kept ready per persona and interest
  keysPerPersona: 4, // the persona's arc plus its strongest interests
  maxAgeDays: 21, // older written sessions are dropped (the persona moved on)
  pendingHours: 12, // a request with no answer by then is asked again
  history: 12, // the persona's own earlier searches on the interest shown to the model
  names: 6, // names read on pages shown to the model
  maxWords: 12,
};

export const writtenKey = (personaId, learnKey) => `${personaId}|${learnKey}`;

export function personaLine(p) {
  return `${p.name}, ${p.age}, ${p.lifeStage}`;
}

/** The persona's own last searches on one interest (newest last). */
export function rememberByKey(byKey, learnKey, searched) {
  const out = { ...(byKey || {}) };
  if (!learnKey) return out;
  const list = [...(out[learnKey] || [])];
  for (const q of searched || []) {
    const k = String(q).toLowerCase();
    const i = list.indexOf(k);
    if (i >= 0) list.splice(i, 1);
    list.push(k);
  }
  out[learnKey] = list.slice(-WRITTEN.history);
  return out;
}

/**
 * Sessions a persona has run on each interest, so the writer can tell how far
 * along it is (round 36, writer.py DEPTH): { [learnKey]: count }.
 */
export function countSitting(sittings, learnKey) {
  if (!learnKey) return sittings || {};
  return { ...(sittings || {}), [learnKey]: ((sittings || {})[learnKey] || 0) + 1 };
}

/**
 * The persona's earlier searches on one interest with when each was last
 * searched, for re-finding (planner.js pickRefind): [[search, lastAt], ...].
 */
export function refindHistory(persona, learnKey) {
  const recent = persona?.recent || {};
  return (persona?.byKey?.[learnKey] || []).filter((q) => recent[q] != null).map((q) => [q, recent[q]]);
}

/** The same across all the persona's interests: [[search, lastAt, key], ...]. */
export function refindAllHistory(persona) {
  const recent = persona?.recent || {};
  return Object.entries(persona?.byKey || {}).flatMap(([key, list]) => list.filter((q) => recent[q] != null).map((q) => [q, recent[q], key]));
}

/** What to ask the app for: sessions for keys whose queue is running low. */
export function wantedTasks(personas, data, rng, now, written = {}, opts = {}) {
  const single = targetStyle(opts.userStyle).single;
  const queue = written.queue || {};
  const pending = written.pending || {};
  const tasks = [];
  // What the other personas searched, or have queued, on the same interest:
  // the writer is asked to pick different things (round 11: personas sharing
  // an interest wrote the same stock list, "reshuffled").
  const taken = (learnKey, pid) => (personas || [])
    .filter((o) => o.id !== pid)
    .flatMap((o) => [...(o.byKey?.[learnKey] || []), ...(queue[writtenKey(o.id, learnKey)] || []).flatMap((s) => s.queries.map((q) => q.toLowerCase()))])
    .slice(-WRITTEN.history);
  for (const p of personas || []) {
    const keys = [];
    if (p.arc) keys.push({ learnKey: `arc:${p.arc.arcId}`, label: p.arc.label, stage: p.arc.stage || null });
    const job = WORK.on ? jobFor(p, data) : null; // round 40
    if (job) keys.push({ learnKey: `work:${job.id}`, label: job.label, stage: 'work' });
    // The interests in focus first (planner.js FOCUS): most sessions go there.
    const focused = new Set((p.focus || []).filter((f) => f.left > 0).map((f) => f.topicId));
    const ranked = (p.interests || [])
      .map((i) => ({ i, t: data.topics.find((t) => t.id === i.topicId), w: i.weight * interestRamp(i, now) }))
      .filter((x) => x.t && x.w > 0)
      .sort((a, b) => focused.has(b.i.topicId) - focused.has(a.i.topicId) || b.w - a.w);
    for (const x of ranked) {
      if (keys.length >= WRITTEN.keysPerPersona) break;
      keys.push({ learnKey: `topic:${x.t.id}`, label: x.t.label, stage: null });
    }
    // AFTER (round 40, personas.js): the freshest finished storyline gets
    // written sessions of its own, read from the storyline's names and history.
    const owned = AFTER.on ? (p.owned || []).slice(-1)[0] : null;
    if (owned) keys.push({ learnKey: `after:${owned.arcId}`, from: `arc:${owned.arcId}`, label: owned.label, stage: 'after' });
    for (const k of keys) {
      const key = writtenKey(p.id, k.learnKey);
      const waiting = Object.values(pending).filter((v) => v.key === key && now - v.at < WRITTEN.pendingHours * 3600e3).length;
      const ready = (queue[key] || []).length;
      const queued = (queue[key] || []).flatMap((s) => s.queries.map((q) => q.toLowerCase()));
      for (let j = ready + waiting; j < WRITTEN.perKey; j++) {
        tasks.push({
          id: `${now.toString(36)}${rng.int(0, 2 ** 30).toString(36)}`,
          key,
          persona: personaLine(p),
          interest: k.label,
          stage: k.stage,
          names_read_before: (p.learned?.[k.from || k.learnKey] || []).slice().sort((a, b) => b.n - a.n).slice(0, WRITTEN.names).map((x) => x.term),
          earlier: [...(p.byKey?.[k.from || k.learnKey] || []), ...queued].slice(-WRITTEN.history),
          // Sessions already run on an interest plus those queued or asked for
          // ahead of this one. Storylines carry their own stage instead.
          ...(k.learnKey.startsWith('topic:') ? { sittings: (p.sittings?.[k.learnKey] || 0) + j } : {}),
          taken: taken(k.learnKey, p.id),
          n: Math.max(1, sampleQueryCount(rng, single)),
        });
      }
    }
  }
  return tasks;
}

export function markPending(written, tasks, now) {
  const pending = { ...(written.pending || {}) };
  for (const [id, v] of Object.entries(pending)) if (now - v.at > WRITTEN.pendingHours * 3600e3) delete pending[id];
  for (const t of tasks) pending[t.id] = { key: t.key, at: now };
  return { ...written, pending };
}

/** Answers from the app go into the queue; unusable searches are dropped. */
export function addWritten(written, results, now, blocked = []) {
  const queue = { ...(written.queue || {}) };
  const pending = { ...(written.pending || {}) };
  for (const r of results || []) {
    const key = pending[r.id]?.key || r.key;
    delete pending[r.id];
    if (!key) continue;
    const queries = cleanQueries(r.queries, blocked);
    if (!queries.length) continue;
    queue[key] = [...(queue[key] || []), { queries, at: now }].slice(-WRITTEN.perKey * 2);
  }
  return { ...written, queue, pending };
}

export function cleanQueries(list, blocked = []) {
  const seen = new Set();
  const out = [];
  for (const raw of list || []) {
    if (typeof raw !== 'string') continue;
    const q = raw.replace(/\s+/g, ' ').trim();
    const k = q.toLowerCase();
    if (!q || q.length > 100 || q.split(' ').length > WRITTEN.maxWords || seen.has(k) || isBlocked(q, blocked)) continue;
    seen.add(k);
    out.push(q);
  }
  return out;
}

/** The oldest usable written session for a key, or null. Does not remove it. */
export function peekWritten(written, key, now) {
  const list = written?.queue?.[key] || [];
  return list.find((s) => now - s.at < WRITTEN.maxAgeDays * DAY && s.queries.length) || null;
}

export function dropWritten(written, key, session) {
  const queue = { ...(written.queue || {}) };
  queue[key] = (queue[key] || []).filter((s) => s !== session && !(s.at === session?.at && s.queries.join('\n') === session?.queries.join('\n')));
  if (!queue[key].length) delete queue[key];
  return { ...written, queue };
}

/** Old sessions and personas that are gone. */
export function pruneWritten(written, personaIds, now) {
  const ids = new Set(personaIds);
  const queue = {};
  for (const [key, list] of Object.entries(written?.queue || {})) {
    if (!ids.has(key.split('|')[0])) continue;
    const keep = list.filter((s) => now - s.at < WRITTEN.maxAgeDays * DAY);
    if (keep.length) queue[key] = keep;
  }
  return { ...(written || {}), queue, pending: written?.pending || {} };
}
