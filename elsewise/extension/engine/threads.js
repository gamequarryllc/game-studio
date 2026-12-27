// Account threads (planner.js THREADS; research rounds 63-72, off until the
// search gate passes). The account keeps a few long-running threads, each on
// one thing the person owns, and now and then a thread takes the place of one
// of the day's sittings, whichever persona sits then. The background app
// writes each thread's searches as one plan with its larger model (app
// writer.py write_thread_plan; docs/why.md 35-36), and each visit takes the
// next searches from it. Pure functions, shared with the simulator.
// SPDX-License-Identifier: GPL-3.0-or-later

import { THREADS } from './planner.js';
import { threadTopic } from './personas.js';
import { sampleQueryCount } from './behavior.js';
import { VOLUME } from './volume.js';

const DAY = 24 * 60 * 60 * 1000;

// repeatShare: the writer's THREAD_PLAN_REPEAT_SHARE (the thing may be looked
// up again until repeats are a fifth of the thread; freeze v4). pendingHours:
// a plan asked for with no answer by then is asked again. maxSearches: the
// most searches one plan is asked for (a long thread at a short gap).
export const THREAD_PLAN = { repeatShare: 0.2, pendingHours: 12, maxSearches: 60 };

/**
 * The threads still running at `now`, topped up to THREADS.count with new
 * ones on topics no other thread or living persona holds (`avoid`). The
 * account's first threads (`first`) get their first visit THREADS.firstDays
 * out, later ones THREADS.gapDays. `names(topic)`: names already read about
 * the thing (the bench seeds 1-3 page names; the app has none). `made`
 * counts threads ever started, for their names. -> { threads, made }
 */
export function refreshThreads(threads, { data, rng, now, userTopics = [], blocked = [], ageBand, avoid = [], first = false, made = 0, names = null }) {
  const out = (threads || []).filter((x) => x.until > now);
  while (out.length < THREADS.count) {
    const t = threadTopic(data, rng, { userTopics, blocked, ageBand, avoid: [...out.map((x) => x.topicId), ...avoid] });
    if (!t) break;
    // Round 77 (THREADS.staggerDays): the account's first threads start apart, not all at once.
    const prev = first && THREADS.staggerDays && out.length ? out[out.length - 1].next : null;
    const next = prev != null ? prev + rng.int(...THREADS.staggerDays) * DAY : now + rng.int(...(first ? THREADS.firstDays : THREADS.gapDays)) * DAY;
    const until = next + rng.int(...THREADS.lifeDays) * DAY;
    const learned = names ? names(t) : [];
    out.push({ topicId: t.id, label: t.label, next, until, root: `thread ${++made}: ${t.label}`, learned });
  }
  return { threads: out, made };
}

/** When a thread is visited next, after a visit at `at` (round 77: in bursts with THREADS.burst). */
export function nextVisit(at, rng) {
  const b = THREADS.burst;
  if (!b) return at + rng.int(...THREADS.gapDays) * DAY;
  if (rng.next() < b.short) return at + rng.int(...b.shortDays) * DAY;
  const days = Math.round(Math.exp(Math.log(b.longMedian) + b.longSigma * rng.normal()));
  return at + Math.min(b.longDays[1], Math.max(b.longDays[0], days)) * DAY;
}

/** The mean days between visits, for sizing a plan ahead of time. */
export function meanGapDays() {
  const b = THREADS.burst;
  if (!b) return (THREADS.gapDays[0] + THREADS.gapDays[1]) / 2;
  const long = Math.min(b.longDays[1], Math.max(b.longDays[0], b.longMedian * Math.exp((b.longSigma ** 2) / 2)));
  return b.short * ((b.shortDays[0] + b.shortDays[1]) / 2) + (1 - b.short) * long;
}

/**
 * A written plan as the app returns it: { thing, left, done, repeats, n,
 * ratio, carry }. ratio: the plan's searches over the searches its visits
 * need (freeze v4: a short plan is spread over all the visits).
 */
export function threadPlan(thing, searches, n) {
  const low = (searches || []).map((q) => q.toLowerCase());
  const need = Math.max(n || 0, low.length);
  return {
    thing: typeof thing === 'string' && thing.trim() ? thing.trim() : null,
    left: [...(searches || [])],
    done: [],
    repeats: low.filter((q, i) => low.indexOf(q) < i).length,
    n: need,
    ratio: need ? low.length / need : 1,
    carry: 0.5, // rounded half up, so the searches spread evenly
  };
}

/** The writer's visit_share: how many of a short plan's searches a visit wanting `want` takes. -> [count, carry] */
export function visitShare(want, ratio, carry) {
  if (!(ratio < 1)) return [want, carry];
  const x = want * ratio + carry;
  const k = Math.floor(x + 1e-9);
  return [k, x - k];
}

/**
 * One visit's searches: the next `k` of the plan (freeze v4: its share of a
 * short plan). When the plan runs out, the thing is looked up again while
 * repeats stay under THREAD_PLAN.repeatShare of the thread, else the visit
 * gets fewer (none: the sitting runs as an ordinary one). The same rule as
 * the bench's split_thread_plan. -> { queries, plan }
 */
export function takeVisit(plan, k) {
  const p = { ...plan, left: [...(plan?.left || [])], done: [...(plan?.done || [])], repeats: plan?.repeats || 0 };
  const [take, carry] = visitShare(k, plan?.ratio ?? 1, plan?.carry ?? 0.5);
  p.carry = carry;
  const qs = [];
  for (let i = 0; i < take; i++) {
    if (p.left.length) qs.push(p.left.shift());
    else if (p.thing && !qs.includes(p.thing)) {
      const again = p.done.some((x) => x.toLowerCase() === p.thing.toLowerCase());
      if (again && p.repeats + 1 > THREAD_PLAN.repeatShare * p.n) break;
      if (again) p.repeats++;
      qs.push(p.thing);
    }
  }
  p.done.push(...qs);
  return { queries: qs, plan: p };
}

function monthOf(at) {
  const d = new Date(at);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

/**
 * Writer requests for threads that have no plan and none asked for lately
 * (`pending`: { [id]: { key, at } }). The app needs the thread's visits ahead
 * of time; it gets the ones expected from the next visit to the thread's end
 * at the mean gap, each with a sampled number of searches (`single`: the
 * user's share of one-search sittings).
 */
export function threadPlanTasks(threads, personaLine, rng, now, { single = null, pending = {} } = {}) {
  const tasks = [];
  const asked = new Set(Object.values(pending || {}).filter((v) => now - v.at < THREAD_PLAN.pendingHours * 3600e3).map((v) => v.key));
  const gap = meanGapDays() * DAY;
  for (const th of threads || []) {
    const key = `thread|${th.root}`;
    if (th.plan || asked.has(key)) continue;
    const from = Math.max(now, th.next);
    const count = Math.max(1, Math.round((th.until - from) / gap));
    const visits = [];
    let total = 0;
    for (let i = 0; i < count && total < THREAD_PLAN.maxSearches; i++) {
      const n = Math.min(Math.max(1, sampleQueryCount(rng, single)), THREAD_PLAN.maxSearches - total);
      visits.push({ n, month: monthOf(from + i * gap) });
      total += n;
    }
    tasks.push({
      id: `${now.toString(36)}${rng.int(0, 2 ** 30).toString(36)}`,
      key,
      thread: th.root,
      persona: personaLine || '',
      interest: th.label,
      names_read_before: (th.learned || []).slice().sort((a, b) => b.n - a.n).slice(0, 6).map((x) => x.term),
      visits,
      // Freeze v6 (docs/why.md 41): the account's other live threads with a plan, so a
      // follow-up word one of them used is not used again (writer.py keep_plan).
      others: (threads || []).filter((o) => o !== th && o.plan)
        .map((o) => ({ thing: o.plan.thing, searches: [...(o.plan.done || []), ...(o.plan.left || [])].slice(0, THREAD_PLAN.maxSearches) })),
    });
  }
  return tasks;
}

/**
 * A thread is due on the local day its `next` time falls in: the end of
 * `now`'s day, the horizon dueThread is asked with.
 */
export function dayEnd(now) {
  const d = new Date(now);
  d.setHours(24, 0, 0, 0);
  return d.getTime();
}

/**
 * Which sitting takes the thread due on a plan day: each sitting of that day
 * that starts takes it with one over the sittings the day can still expect
 * (its planned slots not yet run, at most as many as the search budget left
 * holds), so each of the day's sittings is about as likely. The judged years
 * gave a due thread to one of the day's sittings at random, after they ran
 * (simulate.mjs); the app has to decide as each sitting starts. Taking the
 * first sitting after the thread's `next` time put 80% of visits on the
 * day's first sitting where the judged years had 45% (eight simulated
 * years, days with two or more sittings, 2026-12-24). The searches a sitting
 * is expected to hold grow on a busy day by `stretch` of the burst, half of
 * the budget gate's own (volume.js searchesPerSession): with the gate's full
 * stretch 59% of visits came first, with none 31%, with half 43%, visits
 * also coming at the judged years' hours (0.4 h before the other sittings,
 * against 0.2 h). A day with no taker leaves the thread due for the next.
 */
export const THREAD_HOST = { stretch: 0.25 };
export function hostChance(sessionsLeft, budgetLeft, burst = 1) {
  const perSession = VOLUME.meanSearchesPerSession * (1 + THREAD_HOST.stretch * (Math.max(0, Math.min(3, burst) - 1)));
  return 1 / Math.max(1, Math.min(sessionsLeft, budgetLeft / perSession));
}

/**
 * Where in its host sitting a visit goes (THREADS.embed). Shipped: always
 * after the host's last search, so on round 89's judged years every one of
 * the 50 visits that shared a sitting closed it, and a strict judge named
 * that as a tell ("they sit at the very end of a session"). Searchers mix
 * tasks inside one sitting and come back to one between others: 47% of
 * time-gap sessions in the AOL log hold two tasks or more, and 74% of the
 * queries sit in such sessions (Lucchese et al. 2011). With `any` on, the
 * visit takes one of the host's places at random, before its first search,
 * between two of them, or after its last, each as likely. Research knob, off.
 */
export const THREAD_PLACE = { any: false };
/** The place for a visit in a host of `n` searches: 0..n (n = after the last). */
export function placeSlot(rng, n) {
  return THREAD_PLACE.any ? rng.int(0, Math.max(0, n)) : Math.max(0, n);
}

/** A thread due for a visit by `now` with something left to search, or null. */
export function dueThread(threads, now) {
  return (threads || []).find((th) => th.next <= now && th.plan && (th.plan.left.length || th.plan.thing)) || null;
}

/**
 * Plans the app wrote ({ thread, thing, queries, n }) go to their threads; a
 * thread that already has one keeps it. Repeats stay (re-finding is part of
 * a thread); anything that is not a short plain string is dropped.
 */
export function addThreadPlans(threads, results, maxWords = 12) {
  return (threads || []).map((th) => {
    const r = (results || []).find((x) => x && x.thread === th.root && Array.isArray(x.queries));
    if (!r || th.plan) return th;
    const qs = r.queries.filter((q) => typeof q === 'string').map((q) => q.replace(/\s+/g, ' ').trim()).filter((q) => q && q.length <= 100 && q.split(' ').length <= maxWords);
    return qs.length ? { ...th, plan: threadPlan(r.thing, qs, r.n) } : th;
  });
}
