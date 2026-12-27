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
  yearDays: 365, // round 61: how long every persona's searches are remembered and avoided
  yearPerKey: 400, // most searches remembered per persona and interest (a year of one interest is far fewer)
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
 * Round 61: every search the persona made on each interest in the last year,
 * { [learnKey]: [[search, at], ...] } oldest first. The writer avoids all of
 * them, and the other personas' (retired ones too): that is what every judged
 * round had. Avoiding only the last 12 let personas re-search each other's
 * short brand names (2% -> 21% of searches) and the analysts found the owner
 * far more often (0 of 8 masked, docs/test-results.md round 61). The model is
 * still shown only the last 12 (writer.py historyPerInterest).
 */
export function rememberYear(wrote, learnKey, searched, now) {
  const out = {};
  for (const [k, list] of Object.entries(wrote || {})) {
    const kept = (list || []).filter(([, at]) => now - at < WRITTEN.yearDays * DAY);
    if (kept.length) out[k] = kept;
  }
  if (!learnKey) return out;
  let list = out[learnKey] || [];
  for (const q of searched || []) {
    const k = String(q).toLowerCase();
    list = list.filter(([x]) => x !== k);
    list.push([k, now]);
  }
  if (list.length) out[learnKey] = list.slice(-WRITTEN.yearPerKey);
  return out;
}

/**
 * A persona's searches on one interest over the last year, oldest first, as
 * [[search, at], ...] (with `now`, older ones left out). Searches kept only in
 * its last-12 list (personas from before round 61) count as oldest.
 */
export function yearHistory(persona, learnKey, now = null) {
  const year = (persona?.wrote?.[learnKey] || []).filter(([, at]) => now == null || now - at < WRITTEN.yearDays * DAY);
  const have = new Set(year.map(([q]) => q));
  return [...(persona?.byKey?.[learnKey] || []).filter((q) => !have.has(q)).map((q) => [q, 0]), ...year];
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

/** Each search once, at its last place. */
function distinct(list) {
  const last = new Map(list.map((q, i) => [q, i]));
  return list.filter((q, i) => last.get(q) === i);
}

/** What to ask the app for: sessions for keys whose queue is running low. */
export function wantedTasks(personas, data, rng, now, written = {}, opts = {}) {
  const single = targetStyle(opts.userStyle).single;
  const queue = written.queue || {};
  const pending = written.pending || {};
  const tasks = [];
  // What the other personas searched in the last year, or have queued, on the
  // same interest, retired personas included (opts.others; round 61): the
  // writer is asked to pick different things (round 11: personas sharing an
  // interest wrote the same stock list, "reshuffled") and drops repeats.
  // Oldest first, so the model is shown the latest.
  const others = opts.others || personas || [];
  const taken = (learnKey, pid) => distinct([
    ...others.filter((o) => o.id !== pid).flatMap((o) => yearHistory(o, learnKey, now)).sort((x, y) => x[1] - y[1]).map(([q]) => q),
    ...(personas || []).filter((o) => o.id !== pid).flatMap((o) => (queue[writtenKey(o.id, learnKey)] || []).flatMap((s) => s.queries.map((q) => q.toLowerCase()))),
  ]).slice(-WRITTEN.yearPerKey); // keeps a request well under the app's 1 MB message limit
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
          earlier: distinct([...yearHistory(p, k.from || k.learnKey, now).map(([q]) => q), ...queued]).slice(-WRITTEN.yearPerKey),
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
