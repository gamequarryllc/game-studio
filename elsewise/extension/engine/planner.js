// Turns personas into a day plan (when sessions happen) and a session plan
// (what gets searched). Pure functions.
// SPDX-License-Identifier: GPL-3.0-or-later

import { MODEL, sampleQueryCount, meanQueryCount, sampleTransition, addTypo } from './behavior.js';
import { typingHabits, interestRamp, ALT_SELF, TYPO_BASE, WORK, jobFor, everydayFor, ACCOUNTS, accountsFor, AFTER, CONCENTRATE } from './personas.js';
import { fillTemplate, isBlocked } from './text.js';
import { targetStyle, POPULATION_STYLE } from './userStyle.js';
const POP_FIX = POPULATION_STYLE.fix;
import { LEARN, namedQuery } from './learn.js';
import { hashString } from './rng.js';

const MIN = 60 * 1000;
const DAY = 24 * 60 * MIN;

// Re-finding (round 20): people look up again what they looked up before.
// Teevan et al. 2007 (Yahoo logs): 33% of queries repeat an earlier query of
// the same user; repeats within half an hour count as one, and an equal-query
// repeat comes back about 20 days later on average. Sanderson & Dumais 2007
// (MSN, 3.3 million queries over 94 days): about 80% of repeats are
// navigational, the short "go to that site again" kind. The share follows the
// user's own repeat share (userStyle.js). Round 20: personas had none at all,
// and the analyst judges named specific searches coming back weeks apart as
// the mark of the real person.
export const REFIND = {
  // Round 26: re-finds on against off, on a frozen commit with the same
  // written searches (12-month view, 32 judges each): hide 13/16 both, mask
  // 5/16 on vs 6/16 off (stricter rule 4/16 vs 8/16), so they went off.
  // Round 46 (judge set v1.1, with jobs and account checks, user A): the
  // owner repeated earlier searches far more often in the judges' view than
  // the personas (4%). Re-finds on: hide 7/7, mask 6/8 against 3/7 (rank
  // AUC 0.54 against 0.63). On again. Control: type.mjs --no-refind.
  on: true,
  minGapDays: 2, // within a day or two a repeat is the same errand (Teevan et al. 2007)
  shortWords: 2, // a navigational repeat is a name or two
  shortShare: 0.8, // Sanderson & Dumais 2007: ~80% of repeats navigational
};

/**
 * While a persona has a life-event storyline running, the share of its
 * sessions that go to the storyline; the rest go to its other interests.
 * 0.6 since round 5 (our own value, never swept until round 33). Storylines
 * held 30-50% of persona searches in round 25's year, and judges named them
 * as typical decoys packed into a few months, while the owner's interests
 * come back all year.
 */
export const ARC = { share: 0.6 };

/**
 * Half-typed site names (round 31, kept). Now and then a session opens with
 * the first letters of a site the persona uses ("zil" for Zillow), sent
 * before autocomplete finished, at the user's own share of such searches
 * (userStyle.js fragmentShare). Without the user's share, none. The lengths
 * are our assumption (the judges cited 1 to 4 letters). Round 31, user A:
 * hide 8 of 8 (7 of 16 without), mask 4 of 8 (1 of 8); strict judges read
 * the persona fragments as a human sign.
 */
export const FRAGMENTS = { on: true, lengths: [[1, 0.3], [2, 0.2], [3, 0.3], [4, 0.2]], from: 'topic' };
/*
 * FRAGMENTS.from, round 41 knob (rejected; 'topic' in the app): where the
 * half-typed start comes from. 'topic': names the persona read or searched
 * on the sitting's interest and the sites it went back to (as since round
 * 31). 'everyday': the few everyday sites the persona uses
 * (personas.js everydayFor), whatever the sitting is about. Round 40's strict
 * judges caught one draw partly by its stubs: they pointed at a persona
 * topic ("eu" before a smart-plug search) and only about 10% led into the
 * search after them, while the owner's own stubs were shortcuts to everyday
 * sites. userStyle.js measures the user's share the same way, as starts of
 * sites they visit. Round 41 (user A, same writes): hide 5 of 7 either way,
 * mask 1 of 4 against 4 of 4; analysts count a topic stub as a sign of a
 * real interest, so 'topic' stays.
 */

/** A fragment to open a session of `n` searches with, or null. */
export function pickFragment(rng, share, names, n) {
  if (!FRAGMENTS.on || !(share > 0) || !n) return null;
  const pool = [...new Set((names || []).map((x) => String(x).toLowerCase().replace(/[^a-z0-9]/g, '')).filter((x) => x.length >= 4 && /^[a-z]/.test(x)))];
  if (!pool.length) return null;
  // A share f of all searches: a session of n gets one with chance f*n/(1-f).
  if (!rng.chance(Math.min(0.9, (share * n) / Math.max(0.05, 1 - share)))) return null;
  const base = rng.pick(pool);
  const k = Math.min(base.length - 1, rng.weighted(FRAGMENTS.lengths));
  // Letters only, as the user's share counts them (userStyle.js fragmentShare).
  return base.slice(0, k).match(/^[a-z]+/)?.[0] || null;
}

/**
 * Round 32 knob (research, off; rejected: user A hide 7 of 8 against 8 of 8,
 * mask 2 of 8 against 4 of 8): time between searches in one sitting
 * follows the user's own (userStyle.js searchGaps): each gap drawn from a
 * log-normal with the user's median and spread, between PACE.minS seconds
 * and just under the 30-minute session break. The bench's fakes were 1.4
 * minutes apart (median 0.8) against the user's 4.8 (median 3.0), and
 * judges named persona searches a minute or two apart in rounds 16 and 30.
 * Without the user's measure, none. The extension does not yet wait out
 * these gaps (engine.js); only the bench uses them.
 */
export const PACE = { on: false, minS: 15, maxS: 29 * 60 };

/** Seconds between the n searches of a session (n - 1 of them), or null. */
export function searchGapsFor(rng, gaps, n) {
  if (!PACE.on || !gaps?.med || !(n > 1)) return null;
  const mu = Math.log(gaps.med * 60);
  const sd = Math.max(0.1, gaps.sd || 0);
  return Array.from({ length: n - 1 }, () => Math.round(Math.min(PACE.maxS, Math.max(PACE.minS, Math.exp(rng.normal(mu, sd))))));
}

/**
 * A round of familiar sites (round 20b): a re-find session as long as any
 * other session goes on to more of the persona's own short earlier searches
 * (site and product names) from its other interests, one per interest, the
 * way people check a few usual places in one sitting. all: [[search, lastAt,
 * key], ...] across the persona's interests. Returns up to k searches.
 */
export function pickRound(rng, all, now, k, taken = [], takenKeys = []) {
  const used = new Set(taken.map((q) => String(q).toLowerCase()));
  const keys = new Set(takenKeys);
  const out = [];
  for (const [q, at, key] of rng.shuffle((all || []).slice())) {
    if (out.length >= k) break;
    if (!q || used.has(q) || keys.has(key) || !Number.isFinite(at) || now - at < REFIND.minGapDays * DAY) continue;
    if (String(q).trim().split(/\s+/).length > REFIND.shortWords) continue;
    used.add(q);
    keys.add(key);
    out.push(q);
  }
  return out;
}

/**
 * Now and then a session is one search this persona made on the interest days
 * or weeks ago, looked up again. history: [[search, lastAt], ...] for the
 * interest. The session chance is set so that re-finds make up `share` of all
 * searches, given sessions of meanQueryCount(single) searches. null = no re-find.
 */
export function pickRefind(rng, history, now, share, single, rounds = false) {
  const old = (history || []).filter(([q, at]) => q && Number.isFinite(at) && now - at >= REFIND.minGapDays * DAY);
  if (!old.length) return null;
  const r = Math.max(0, Math.min(0.9, Number(share) || 0));
  const m = meanQueryCount(single);
  // A lone re-find stands for one search, a round for a session's worth.
  const mr = rounds ? m : 1;
  if (!rng.chance((r * m) / (mr - r * mr + r * m))) return null;
  const short = old.filter(([q]) => String(q).trim().split(/\s+/).length <= REFIND.shortWords);
  const pool = short.length && (short.length === old.length || rng.chance(REFIND.shortShare)) ? short : old;
  return rng.pick(pool)[0];
}
// Focus (round 20): a persona is into two things at a time besides its
// storyline, and stays with each for a few sessions before another takes its
// place. With weights spread over 5-12 interests at a light user's volume,
// about 30% of persona sessions in 90 days fell on an interest touched once
// and never again (19 of 32 interests in run 9); every analyst judge set
// those "clean one-off pairs that never return" aside as decoys and ranked
// the interests that came back over weeks as real. People resume tasks over
// several sessions (MacKay & Watters 2012, multisession web tasks); the
// numbers below are tuning defaults. Depth, not calendar time, ends a focus,
// so a heavier user's personas move on sooner and a light user's stay longer.
export const FOCUS = {
  size: 2, // interests in focus at once, besides the storyline
  sessions: [3, 6], // sessions an interest stays in focus
  stray: 0.15, // share of interest sessions on something outside the focus
};

/**
 * Round 39 knob (off until judged): interests come back. In round 31's
 * simulated years 40-46% of a persona's interests were one burst of sittings
 * that never came back, over a mean span of 32-38 days, and round 37-38's
 * analysts named exactly that ("short tidy bursts that never return") as the
 * decoy sign, while ranking as genuine the interests that came back over
 * months, the persona ones included. People return to topics across sessions
 * days and weeks apart (MacKay & Watters 2012; Kotov et al. 2011). With the
 * knob on, more interest sittings fall outside the focus (stray), and those
 * go mostly back to interests the persona already sat on, weighted by how
 * often (1 + earlier sittings). The numbers are ours.
 */
export const RETURNS = { on: false, stray: 0.35 };

/**
 * Plan B knob (round 62, research, off until judged): flatter fake topics.
 * A review of 159 saved analyst answers over 27 distinct simulated years
 * (2026-12-20) found the one plan feature that predicts masking in every
 * subset is flatness: years whose 5 biggest fake topics hold under 35% of the
 * fake lines passed 57% of analysts, the rest 21% (rank correlation -0.59,
 * -0.50 without the best year), and years with 14 or more fake topics of 8+
 * lines passed 47% against 29%. Round 59 (fewer, deeper themes) pushed the
 * top-5 share to 41-52% and lost hide and mask. The biggest topics are the
 * ones several personas share over the year (the user's own topics each
 * persona starts on, a job handed on at retirement), so the cap is on the
 * account: with the knob on, a sitting skips a job, storyline or interest
 * that already holds more than `cap` of the account's fake sittings in the
 * last year (after `warm` sittings), and an interest over the cap keeps
 * `damp` of its weight. opts.account carries the account's counts. The
 * numbers are ours.
 */
export const FLATTEN = { on: false, cap: 0.07, warm: 30, damp: 0.1 };

/**
 * Long threads (round 63; shipped, see THREADS after THREAD_SHAPE). In the
 * same review, 81% of the failed analyst answers put one owner thread at rank
 * 1-3: a low-key thread on one specific thing that the owner looked up again
 * every so often across most of the year. Fake topics almost never have that
 * shape (under one per judged page; about half of them live inside two
 * months), and among fake topics of 5+ lines the ones spread over 5+ months
 * reached an analyst's top five about 58% of the time, against 21% inside
 * one month. People do keep coming back to one task or interest across many
 * sessions, weeks apart (MacKay & Watters 2012; Kotov et al. 2011). With the
 * knob on, the account keeps `count` threads on interests near the user's
 * (never their own); now and then (every `gapDays`) a thread takes the place
 * of one of the day's sittings, whichever persona sits then, for `lifeDays`
 * before a new thread starts. The first visit comes `firstDays` after the
 * account starts. The numbers are ours.
 */
/**
 * Round 77 thread shape (on since the search gate, see THREADS below). Strict judges found threads by their shape, not their wording
 * (rounds 72-74, Fable review PM6): 97-100% of thread visits were sittings
 * on the thread alone, the account's threads all began within a few weeks of
 * install, and visits came on a steady 6-30 day rhythm (gap CV about 0.4;
 * a real person's long-running topic comes back far less evenly, often a
 * day or two apart, then not for weeks). With `embed` > 0 that share of visits is searched
 * right after an ordinary sitting of the day (its host, kept whole) instead
 * of taking its place, and never two threads in one host or on one day;
 * with `burst` the next visit comes 1-3 days later with chance `short`,
 * else after a long silence (log-normal around `longMedian` days, clipped to
 * `longDays`); with `staggerDays` the account's first threads start that
 * many days apart instead of all within `firstDays`. People come back to
 * long tasks across many sessions (MacKay & Watters 2012); the numbers are
 * ours, screened on simulated years (research register, thread-shape).
 */
export const THREAD_SHAPE = { embed: 0.6, burst: { short: 0.65, shortDays: [1, 3], longMedian: 30, longSigma: 0.9, longDays: [10, 150] }, staggerDays: [30, 50] };
/**
 * Shipped (search gate, freeze v6 repeats: rounds 82-85): threads on, 4 of
 * them, with the round 77 shape above and topics drawn by tier
 * (personas.js THREAD_TOPICS.byTier). These are exactly the settings the
 * judged years were simulated with (simulate.mjs --threads on
 * --thread-count 4 --thread-shape on --thread-tiers on; gapDays,
 * firstDays and lifeDays at the values below). In the app a thread is only
 * visited once the writer's thread model has written its plan (manifest
 * "threadModel", 12 GB of RAM or more); without it there are no threads.
 */
export const THREADS = { on: true, count: 4, gapDays: [8, 40], firstDays: [7, 60], lifeDays: [240, 480], ...structuredClone(THREAD_SHAPE) };

/** FLATTEN: does this topic already hold more than its share of the account's sittings? */
function overCap(account, key) {
  if (!FLATTEN.on || !account) return false;
  return account.total >= FLATTEN.warm && (account.counts[key] || 0) / account.total > FLATTEN.cap;
}

/**
 * The persona's focus after keeping what still applies and topping up from
 * its started interests: [{ topicId, left }]. topics: [{ i, t }] as in
 * planSession. Pure; the caller stores plan.focus on the persona.
 */
export function currentFocus(persona, topics, now, rng) {
  const live = topics.filter((x) => interestRamp(x.i, now) > 0);
  const keep = (persona.focus || []).filter((f) => f.left > 0 && live.some((x) => x.i.topicId === f.topicId));
  const out = keep.slice(0, FOCUS.size).map((f) => ({ ...f }));
  while (out.length < FOCUS.size) {
    const rest = live.filter((x) => !out.some((f) => f.topicId === x.i.topicId));
    const x = rng.weighted(rest, (y) => y.i.weight * interestRamp(y.i, now));
    if (!x) break;
    out.push({ topicId: x.i.topicId, left: rng.int(...FOCUS.sessions) });
  }
  return out;
}

const HOUR_BUCKETS = { morning: [5, 12], afternoon: [12, 17], evening: [17, 22], night: [21, 27] };

/**
 * Session start times for one persona on one local day.
 * dayStart: local midnight in ms. intensity: 0.5 (low) .. 1.5 (high).
 */
export function planDay(persona, dayStart, rng, { intensity = 1, isWeekend = false, hours = null } = {}) {
  const [lo, hi] = MODEL.sessionsPerPersonaPerDay;
  let count = rng.int(lo, hi) * intensity * (isWeekend ? persona.rhythm.weekendFactor : 1);
  count = Math.max(1, Math.min(8, Math.round(count)));

  const { wake, sleep, workStart, workEnd } = persona.rhythm;
  const slots = [];
  for (let h = wake; h < sleep; h += 0.25) {
    let w = 1;
    if (!isWeekend && workStart != null && h >= workStart && h < workEnd) w = 0.4; // fewer at work
    if (h >= 12 && h < 13) w *= 1.3; // lunch break bump
    if (h >= 19 && h < 22.5) w *= 1.4; // evening peak
    w *= hourFit(hours, h);
    slots.push([h, w]);
  }
  // Round 16: the owner searched late at night and the personas never did
  // ("nothing after 21:00"). Hours outside the persona's usual day get some
  // weight when the user is clearly active then (well above the hourFit floor),
  // never when they are not, and never without the user's hour profile.
  if (Array.isArray(hours) && hours.length === 24) {
    for (let h = sleep; h < wake + 24; h += 0.25) {
      const fit = (hourFit(hours, h % 24) - HOUR_FIT.floor) / (1 - HOUR_FIT.floor);
      if (fit >= HOUR_FIT.offDayMin) slots.push([h, HOUR_FIT.offDay * fit]);
    }
  }
  // Round 22: with the persona's own day shape, persona searches still sat
  // in other hours than the owner's (hour-of-day distance 0.41-0.48; almost
  // none late at night for an owner often active then), and a
  // year-long judge said so. Blend in the user's own hour shares directly.
  if (Array.isArray(hours) && hours.length === 24 && HOUR_FIT.follow > 0) {
    const sum = slots.reduce((a, [, w]) => a + w, 0) || 1;
    const share = (i) => (hours[(i + 23) % 24] + 4 * hours[i] + hours[(i + 1) % 24]) / 6 + HOUR_FIT.userFloor;
    const us = [];
    for (let q = 0; q < 96; q++) us.push([wake + q / 4, share(Math.floor(wake + q / 4) % 24)]);
    const usum = us.reduce((a, [, w]) => a + w, 0) || 1;
    for (const sl of slots) sl[1] = (1 - HOUR_FIT.follow) * (sl[1] / sum);
    for (const [h, w] of us) slots.push([h, HOUR_FIT.follow * (w / usum)]);
  }
  const gap = MODEL.minSessionGapMinutes / 60;
  const picked = [];
  // WORK (round 40, off by default): on some workdays a burst of the day's
  // sittings falls in the persona's work hours (the day's count is unchanged).
  if (WORK.on && !isWeekend && workStart != null && rng.chance(WORK.days)) {
    const k = Math.min(count, rng.int(...WORK.perDay));
    const anchor = rng.range(workStart, Math.max(workStart, workEnd - 1.5));
    for (let g = 0; picked.length < k && g < 50; g++) {
      const h = anchor + rng.range(0, 1.5);
      if (h < workEnd && picked.every((p) => Math.abs(p - h) >= gap)) picked.push(h);
    }
  }
  let guard = 0;
  while (picked.length < count && guard++ < 200) {
    const h = rng.weighted(slots) + rng.range(0, 0.25);
    if (picked.every((p) => Math.abs(p - h) >= gap)) picked.push(h);
  }
  return picked.sort((a, b) => a - b).map((h) => Math.round(dayStart + h * 60 * MIN));
}

/**
 * Round 7: searches at hours the user is never online gave personas away
 * (an AI judge spotted searches in hours the owner is inactive). With the
 * user's own hour-of-day profile (userStyle.hourProfile, from local history
 * before install), each slot is weighted by how active the user is then,
 * smoothed over neighbouring hours, with a small floor so no hour is
 * impossible.
 */
export const HOUR_FIT = { floor: 0.05, offDay: 0.5, offDayMin: 0.25, follow: 0.7, userFloor: 0, source: 'all' };

/**
 * Round 27 knob: which of the user's hour profiles persona searches follow.
 * 'all' = every page visited (the profile so far); 'searches' = the user's own
 * searches, when there are at least SEARCH_HOURS_MIN of them, else 'all'.
 * Round 26's judges caught user A's persona searches at night: the
 * owner's own searches never fell in those hours, but some page
 * visits did, and search history shows searches. Round 27 (user A, 16
 * judges): 'searches' hid 1/8 against 5/8 and masked 2/8 against 1/8, so
 * 'all' stays.
 */
export function styleHours(style) {
  if (HOUR_FIT.source === 'searches' && Array.isArray(style?.searchHours) && style.searchHours.length === 24) return style.searchHours;
  return style?.hours ?? null;
}
export function hourFit(hours, h) {
  if (!Array.isArray(hours) || hours.length !== 24) return 1;
  const max = Math.max(...hours) || 1;
  const i = Math.floor(h) % 24;
  const v = (hours[(i + 23) % 24] + 2 * hours[i] + hours[(i + 1) % 24]) / 4;
  return HOUR_FIT.floor + (1 - HOUR_FIT.floor) * Math.min(1, v / max);
}

function hourBucketBoost(topic, hour) {
  const b = HOUR_BUCKETS[topic.hours];
  if (!b) return 1;
  const h = hour < 5 ? hour + 24 : hour;
  return h >= b[0] && h < b[1] ? 1.6 : 1;
}

function topicPool(topic, slots, rng) {
  return topic.queries.map((q) => fillTemplate(rng ? nearMe(q, rng) : q, slots));
}

/**
 * Round 7: search engines know roughly where you are, so people mostly type
 * "near me" rather than their own city; persona searches named cities, which
 * pinned the account to places. "{city}" becomes "near me" NEAR_ME of the time:
 * "golf courses {city}" -> "golf courses near me", "{city} cycling routes" ->
 * "cycling routes near me", "things to do in {city}" -> "things to do near me".
 */
export const NEAR_ME = 0.7;
export function nearMe(template, rng) {
  if (!template.includes('{city}') || template.includes('{city2}') || /\bvs\b/.test(template) || !rng.chance(NEAR_ME)) return template;
  const t = template.replace(/\s*\b(in|near|around)\s+\{city\}/i, ' ').replace(/\{city\}/, ' ').replace(/\s+/g, ' ').trim();
  return /\bnear me\b/.test(t) ? t : `${t} near me`;
}

const MODIFIERS = ['review', 'price', 'reddit', 'near me', 'for beginners', '{thisYear}', 'cheap'];
const SUFFIXES = ['review', 'reviews', 'price', 'cost', 'reddit', 'near me', 'for beginners', '{thisYear}', 'cheap', 'ideas', 'tips', 'guide', 'worth it', 'pros and cons', 'deals', 'options', 'list'];
const PREFIXES = ['best', 'cheap', 'top', 'good', 'affordable', 'budget', 'easy', 'new', 'used'];
const SYNONYMS = [['cheap', 'affordable', 'budget', 'inexpensive'], ['best', 'top', 'good', 'top rated'], ['reviews', 'ratings', 'review'], ['guide', 'tips', 'advice'], ['price', 'cost', 'prices'], ['near me', 'nearby', 'local'], ['ideas', 'inspiration'], ['vs', 'or', 'versus']];
const HEAD_STOP = new Set(['best', 'cheap', 'good', 'near', 'with', 'from', 'what', 'worth', 'review', 'reviews', 'price', 'cost', 'ideas', 'tips', 'guide', 'beginner', 'beginners', 'easy', 'vs', 'versus', 'list', 'options', 'deals', 'sale', 'free', 'online', 'local', 'nearby', 'reddit', 'this', 'that', 'your', 'when', 'where', 'much', 'basics', 'series', 'season', 'today', 'schedule', 'ranking', 'setup', 'plans', 'comparison', 'problems', 'size', 'limits', 'records', 'search', 'home', 'history', 'basics', 'checklist', 'recipe', 'interview', 'business', 'template', 'software', 'account', 'questions', 'app', 'cooking', 'gaming', 'games']);
// The label's last word counts as a noun only if the topic's own searches
// use it too ("fishing" yes; "basics" from "Investing basics" no).
const labelHead = (t) => {
  const w = String(t?.label || '').split(' ').pop().toLowerCase();
  return w && !HEAD_STOP.has(w) && (t.queries || []).some((q) => q.toLowerCase().split(/\s+/).includes(w)) ? w : null;
};
const SAFE_SUFFIXES = ['reddit'];
// The year fits only list-style searches ("best tents 2026"), not "fish tank cycling 2026".
const withYear = (q, slots) => (/^(best|top)\b/i.test(q) ? `${q} ${slots.thisYear}` : `${q} reddit`);
const QUESTIONS = ['is {q} worth it', 'how much is {q}', 'what is the best {q}', '{q} worth it?', 'how to choose {q}'];

/**
 * Reword a template query the way this persona types (rule C5). Shipped
 * templates are only starting points: per-install style, favourite words,
 * dropped words and question forms make the actual searches differ between
 * installs. The words come from common real query shapes, not headlines (C3).
 */
export function restyle(rng, q, style, slots) {
  const st = { restyle: 0.75, shorten: 0.3, question: 0.1, dropWord: 0.1, local: 0.15, both: 0.1, favorites: [], ...(style || {}) };
  // Round 5: an AI judge spotted reworded searches that no person would type
  // ("living in tips", "mortgage rates today tips"). Reword less often, and
  // keep a rewording only if it still reads like a real search.
  if (!rng.chance(st.restyle * RESTYLE_DAMP)) return q;
  let words = q.split(' ');
  // Drop an inner word, never the last (the head noun) or part of a place
  // ("board game cafe new" from "... new york", round 7).
  const placeWords = new Set([slots.city, slots.city2, slots.state].filter(Boolean).join(' ').toLowerCase().split(/\s+/));
  // Only filler words go: dropping "game" from "board game cafe" breaks a compound.
  if (words.length > 3 && rng.chance(st.dropWord)) {
    const i = rng.int(1, words.length - 2);
    const w = words[i].toLowerCase();
    if (!placeWords.has(w) && (PREFIXES.includes(w) || SUFFIXES.includes(w) || ['for', 'the', 'a', 'to', 'of', 'in', 'with', 'and'].includes(w))) words.splice(i, 1);
  }
  // Shorter is common (mean query ~2.8 words). People drop modifiers and keep
  // the head noun, which comes last in English: keep the last two words.
  // Round 7: keeping the last two words dropped the head ("tasting
  // philadelphia"). Drop what people leave out instead: the place, leading
  // modifiers ("best", "cheap") and trailing add-ons ("review", "tips").
  const short = words.length >= 3 && rng.chance(st.shorten);
  if (short) {
    const place = String(slots.city2 || slots.city || '').toLowerCase();
    let w2 = words.join(' ');
    if (place && w2.toLowerCase().includes(place)) w2 = w2.replace(new RegExp(`\\s*\\b(in |near )?${place.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i'), '');
    let ws = w2.split(' ').filter(Boolean);
    while (ws.length > 1 && PREFIXES.includes(ws[0].toLowerCase())) ws.shift();
    while (ws.length > 1 && SUFFIXES.includes(ws[ws.length - 1].toLowerCase())) ws.pop();
    const filler = (x) => PREFIXES.includes(x.toLowerCase()) || SUFFIXES.includes(x.toLowerCase()) || SYNONYMS.some((set) => set.includes(x.toLowerCase()));
    if (ws.length && ws.length < words.length && !ws.every(filler)) words = ws;
  }
  // Swap a word for a synonym people also use.
  words = words.map((w) => {
    const set = SYNONYMS.find((s) => s.includes(w.toLowerCase()));
    return set && rng.chance(0.5) ? rng.pick(set) : w;
  });
  let out = words.join(' ');
  const place = slots.city2 || slots.city;
  const hasPlace = (x) => place && x.toLowerCase().includes(String(place).toLowerCase());
  const keep = (x) => (natural(x, slots) ? x.replace(/\s+/g, ' ').trim() : q);
  if (short && rng.chance(0.5)) return keep(out);
  // Round 5: generic place names, prefixes and suffixes glued onto any search
  // produced things no one types ("cheap like succession in philadelphia",
  // "anime this season ideas"). Only add-ons that fit nearly any search stay.
  if (rng.chance(st.both)) out = rng.chance(0.5) ? withYear(out, slots) : `${out} reddit`;
  return keep(out);
}

/**
 * Share of kept typos followed by the same search spelled right. Assumption:
 * the engine often corrects the spelling itself ("Showing results for"), but
 * the round 7 judge saw the owner retype most typos; to be tuned.
 */
export const TYPO_RETRY = 0.6;
/**
 * Round 7: about 12% of persona searches carried a typo and the judge found
 * them far more frequent than the owner's. 10-15% (Cucerzan & Brill 2004)
 * counts every misspelt query in a log, rare words included; typos a person
 * leaves in their own history look rarer. Halved, then scaled by the user's
 * own retyped-typo share.
 */
export const TYPO_SCALE = 0.5;
/** Names are lowercased at this share of the user's lowercase rate. */
export const NAME_LOWER = 0.6;
/** Share of specialising steps that add a suffix instead of a narrower search. */
export const SPECIALIZE_SUFFIX = 0.3;
/** Share of one-word searches still made from topic nouns when no names are known. */
export const HEADS_WITHOUT_NAMES = 0.25;
/** Longest stretch of a session on a busy day (round 7, tuning). */
export const BURST_MAX = 3;

/** Reword at most this share of the persona's own rate (round 5). */
const RESTYLE_DAMP = 0.6;
const DANGLING = new Set(['in', 'for', 'to', 'of', 'the', 'a', 'an', 'vs', 'or', 'with', 'near', 'and', 'on', 'at', 'is', 'how', 'what', 'best', 'top', 'cheap', 'good']);
const STARTS_BAD = new Set(['this', 'that', 'these', 'those', 'near', 'like', 'in', 'for', 'to', 'of', 'vs', 'versus', 'or', 'with', 'and', 'on', 'at', 'tips', 'ideas', 'guide', 'list', 'options', 'review', 'reviews', 'price', 'cost']);

/**
 * Does a reworded search still read like something a person types? Rejects
 * fragments that end on a function word, start with one, repeat a word,
 * stack two modifiers on a bare number, or ask a question about a fragment.
 */
export function natural(q, slots = {}) {
  const w = q.toLowerCase().split(/\s+/).filter(Boolean);
  if (!w.length) return false;
  if (DANGLING.has(w[w.length - 1]) || STARTS_BAD.has(w[0])) return false;
  if (/^\d+$/.test(w[0]) && w.length <= 2) return false;
  if (new Set(w).size < w.length) return false;
  // Only a place left ("new york" after shortening).
  const places = [slots.city, slots.city2, slots.state].filter(Boolean).map((x) => String(x).toLowerCase());
  if (places.includes(w.join(' '))) return false;
  // Two add-ons stacked ("meal prep ideas review", "near me price").
  const ADDON = new Set([...STARTS_BAD, 'cheap', 'reddit', 'me', 'deals', 'sale', 'beginners']);
  if (w.length >= 3 && ADDON.has(w[w.length - 1]) && ADDON.has(w[w.length - 2])) return false;
  if (w.includes('me') && w[w.length - 1] !== 'me') return false; // "near me" goes last
  // "living in tips": a preposition with only a generic add-on after it.
  if (w.length >= 2 && ['in', 'for', 'to', 'of', 'with', 'near'].includes(w[w.length - 2]) && STARTS_BAD.has(w[w.length - 1])) return false;
  if (/^(is|how much is|what is the best|where to find|how to choose)\b/.test(w.join(' ')) && w.length > 7) return false;
  return true;
}

/**
 * Round 44 (ACCOUNTS): which accounts one check visits (1-4, most often one;
 * more often the categories people check most) and what the persona types
 * for each: its habitual search for that site (ACCOUNTS.habit), else
 * another way of searching for it. Two accounts on one site give one search.
 */
export function accountQueries(rng, accounts, key) {
  const k = rng.weighted(ACCOUNTS.size);
  const pool = accounts.slice();
  const out = [];
  while (out.length < k && pool.length) {
    const a = rng.weighted(pool, (x) => x.check);
    pool.splice(pool.indexOf(a), 1);
    const habit = a.queries[hashString(`${key}|${a.id}`) % a.queries.length];
    const q = rng.chance(ACCOUNTS.habit) ? habit : rng.pick(a.queries);
    if (!out.includes(q)) out.push(q);
  }
  return out;
}

/**
 * Plan one session for a persona.
 * opts: { now, blocked, searchesLeft, hour }
 */
/**
 * AFTER: the storylines a persona finished (or shelved part way), each with
 * its weight now: 0.5 ^ (age / AFTER.halfLifeDays). A sitting goes back to
 * one with chance AFTER.share x the freshest weight.
 */
export function ownedThreads(persona, data, now) {
  return (persona.owned || [])
    .map((o) => ({ o, def: data.arcs.find((a) => a.id === o.arcId), w: 0.5 ** (Math.max(0, now - o.since) / (AFTER.halfLifeDays * DAY)) }))
    .filter((x) => x.def);
}

export function planSession(persona, data, rng, opts = {}) {
  const now = opts.now ?? Date.now();
  const hour = opts.hour ?? new Date(now).getHours();
  const blocked = opts.blocked || [];
  const year = new Date(now).getFullYear();
  const baseSlots = { city: persona.city, state: persona.arc?.slots?.state, thisYear: String(year), nextYear: String(year + 1) };
  // Mostly the persona's own (the user's) region; now and then a trip elsewhere.
  if (data.population?.cities && rng.chance(ALT_SELF.travelChance)) baseSlots.city = rng.pick(data.population.cities.map((c) => c[0]).filter((c) => c !== persona.city));

  const topics = persona.interests
    .map((i) => ({ i, t: data.topics.find((t) => t.id === i.topicId) }))
    .filter((x) => x.t);

  const arcDef = persona.arc && data.arcs.find((a) => a.id === persona.arc.arcId);
  // With the on-device writer on, a session runs only on an interest that has
  // a written session ready: template searches are what the judges caught
  // (round 6-8), and the bench drops a session the writer left empty, so the
  // product does the same (round 20). Nothing ready: no session.
  const ready = (key) => !opts.writtenOnly || !!opts.writtenFor?.(key);
  // WORK (round 40): a weekday sitting in the persona's work hours is mostly
  // about its job.
  const job = WORK.on ? jobFor(persona, data) : null;
  const at = new Date(now);
  const clock = at.getHours() + at.getMinutes() / 60;
  // ACCOUNTS (round 44, off in the app): now and then a sitting checks a few
  // of the persona's own everyday accounts. opts.kind 'account' asks for one
  // (the simulator draws those on a stream of their own).
  const accounts = opts.kind === 'account' || (ACCOUNTS.on && opts.kind !== 'thread' && rng.chance(ACCOUNTS.share)) ? accountsFor(persona, data, opts.ownHosts) : null;
  const accountTurn = !!accounts?.length;
  // opts.kind 'after' asks for a tail sitting (the simulator draws those on a
  // stream of their own, so the rest of the year stays as it was);
  // opts.tails false keeps them out of an ordinary sitting.
  const forcedTail = opts.kind === 'after';
  // opts.kind 'thread' (THREADS, round 63) asks for a sitting on the account
  // thread opts.thread.topicId, whatever the persona's own interests are.
  const forcedThread = opts.kind === 'thread' ? data.topics.find((t) => t.id === opts.thread?.topicId) : null;
  if (opts.kind === 'thread' && (!forcedThread || !ready(`topic:${forcedThread.id}`))) return null;
  const atWork = !accountTurn && !forcedTail && !forcedThread && !!job && at.getDay() >= 1 && at.getDay() <= 5 && clock >= persona.rhythm.workStart && clock < persona.rhythm.workEnd && ready(`work:${job.id}`) && !overCap(opts.account, `work:${job.id}`) && rng.chance(WORK.atWork);
  // AFTER (built for round 40, judged as round 56, off by default): now and then a sitting goes
  // back to a storyline the persona finished, less often as it ages
  // (personas.js). Work and account turns come first.
  const owned = (forcedTail || (AFTER.on && opts.tails !== false)) && !accountTurn && !atWork && !forcedThread
    ? ownedThreads(persona, data, now).filter((x) => ready(`after:${x.o.arcId}`))
    : [];
  const tail = forcedTail
    ? (owned.length ? rng.weighted(owned, (x) => x.w) : null)
    : owned.length && rng.chance(AFTER.share * Math.max(...owned.map((x) => x.w))) ? rng.weighted(owned, (x) => x.w) : null;
  if (forcedTail && !tail) return null;
  const useArc = !accountTurn && !atWork && !tail && !forcedThread && arcDef && !overCap(opts.account, `arc:${persona.arc.arcId}`) && rng.chance(ARC.share) && ready(`arc:${persona.arc.arcId}`);

  let label;
  let kind;
  let learnKey;
  let pools; // { current, narrower, broader }
  let switchPool;
  let focus = persona.focus || null;
  if (accountTurn) {
    kind = 'account';
    label = ACCOUNTS.label;
    learnKey = 'accounts';
    pools = { current: accounts.flatMap((a) => a.queries) };
    pools.narrower = pools.current;
    pools.broader = pools.current;
  } else if (atWork) {
    kind = 'work';
    label = job.label;
    learnKey = `work:${job.id}`;
    pools = { current: job.queries.map((q) => fillTemplate(q, baseSlots)) };
    pools.narrower = pools.current;
    pools.broader = pools.current;
  } else if (tail) {
    kind = 'arc';
    label = tail.o.label;
    learnKey = `arc:${tail.o.arcId}`;
    const slots = { ...tail.o.slots, ...baseSlots, city: persona.city };
    const poolFor = (k) => (tail.def.stages[k] ? tail.def.stages[k].queries.map((q) => fillTemplate(nearMe(q, rng), slots)) : null);
    const at = tail.o.stage === 'after' ? 'decision' : tail.o.stage;
    pools = { current: poolFor(at), narrower: poolFor('decision') || poolFor(at), broader: poolFor('narrow') || poolFor(at) };
  } else if (forcedThread) {
    kind = 'interest';
    label = forcedThread.label;
    learnKey = `topic:${forcedThread.id}`;
    pools = { current: topicPool(forcedThread, baseSlots, rng) };
    pools.narrower = pools.current;
    pools.broader = pools.current;
  } else if (useArc) {
    kind = 'arc';
    label = persona.arc.label;
    learnKey = `arc:${persona.arc.arcId}`;
    const slots = { ...persona.arc.slots, ...baseSlots, city: persona.city };
    const st = ['broad', 'narrow', 'decision'];
    const i = st.indexOf(persona.arc.stage);
    const poolFor = (k) => (arcDef.stages[k] ? arcDef.stages[k].queries.map((q) => fillTemplate(nearMe(q, rng), slots)) : null);
    pools = { current: poolFor(st[i]), narrower: poolFor(st[i + 1]) || poolFor(st[i]), broader: poolFor(st[i - 1]) || poolFor(st[i]) };
  } else {
    kind = 'interest';
    focus = currentFocus(persona, topics, now, rng);
    const usable = topics.filter((x) => ready(`topic:${x.t.id}`));
    const inFocus = usable.filter((x) => focus.some((f) => f.topicId === x.i.topicId));
    const stray = usable.filter((x) => !inFocus.includes(x));
    // CONCENTRATE (round 59) turns returns on at its own share.
    const returnsOn = RETURNS.on || CONCENTRATE.on;
    const from = inFocus.length && (!stray.length || !rng.chance(CONCENTRATE.on ? CONCENTRATE.returnsStray : RETURNS.on ? RETURNS.stray : FOCUS.stray)) ? inFocus : stray;
    // RETURNS: a stray sitting goes back to an interest the persona already
    // sat on (more often the more it did), never to a new one; new ones come
    // through the focus.
    const been = (x) => persona.sittings?.[`topic:${x.t.id}`] || 0;
    const back = returnsOn && from === stray && stray.some(been) ? (x) => been(x) : () => 1;
    const flat = (x) => (overCap(opts.account, `topic:${x.t.id}`) ? FLATTEN.damp : 1);
    const choice = rng.weighted(from, (x) => x.i.weight * interestRamp(x.i, now) * hourBucketBoost(x.t, hour) * back(x) * flat(x)) || rng.weighted(usable, (x) => x.i.weight * interestRamp(x.i, now) * hourBucketBoost(x.t, hour) * flat(x));
    if (!choice) return null;
    focus = focus.map((f) => (f.topicId === choice.i.topicId ? { ...f, left: f.left - 1 } : f));
    label = choice.t.label;
    learnKey = `topic:${choice.t.id}`;
    pools = { current: topicPool(choice.t, baseSlots, rng) };
    pools.narrower = pools.current;
    pools.broader = pools.current;
  }
  const nouns = (list) => (list || []).filter(Boolean).map((x) => String(x).toLowerCase()).filter((x) => x && !/[&/]/.test(x) && x.split(' ').length <= 2 && !isBlocked(x, blocked));
  // Words a topic keeps coming back to (in two or more of its searches) are
  // its nouns: "bike", "sourdough", "tent". Not ad-category words
  // ("entertainment", "wellness"): nobody searches those.
  const recurring = (qs) => {
    const c = new Map();
    for (const q of qs || []) for (const w of new Set(q.toLowerCase().split(/\s+/))) if (w.length >= 4 && !/[\d{}]/.test(w) && !HEAD_STOP.has(w)) c.set(w, (c.get(w) || 0) + 1);
    const lastWords = new Set((qs || []).map((q) => q.toLowerCase().split(/\s+/).pop()));
    return [...c].filter(([w, n]) => n >= 2 && lastWords.has(w)).map(([w]) => w);
  };
  const topicDef = kind === 'interest' ? data.topics.find((t) => t.label === label) : null;
  const arcNow = tail ? { def: tail.def, slots: tail.o.slots } : { def: arcDef, slots: persona.arc?.slots };
  const heads = kind === 'account'
    ? []
    : kind === 'work'
    ? nouns(recurring(job.queries))
    : kind === 'arc'
    ? nouns([...['car_model', 'dog_breed', 'destination'].map((k) => arcNow.slots?.[k]).filter((v) => v && label.includes(v)), ...recurring(Object.values(arcNow.def.stages).flatMap((st) => st.queries))])
    : nouns([labelHead(topicDef), ...recurring(topicDef?.queries)]);
  const others = topics.filter((x) => x.t.label !== label && interestRamp(x.i, now) > 0);
  switchPool = others.length ? topicPool(rng.weighted(others, (x) => x.i.weight * interestRamp(x.i, now)).t, baseSlots, rng) : pools.current;

  const clean = (list) => (list || []).filter((q) => q && !isBlocked(q, blocked));
  pools.current = clean(pools.current);
  pools.narrower = clean(pools.narrower);
  pools.broader = clean(pools.broader);
  switchPool = clean(switchPool);
  if (!pools.current.length) return null;

  const max = Math.max(0, opts.searchesLeft ?? Infinity);
  // On a busy day (budget well above its mean) sessions run longer, so a
  // burst is one chain of searches, not many unrelated one-search sessions.
  const burst = Math.max(1, Math.min(BURST_MAX, opts.burst || 1));
  // Round 16: a busy day no longer stretches sessions into chains (personas
  // ran 4-8 searches in a row three times as often as the owner, and the
  // judge read them as "a buyer's guide"); it brings more sessions instead.
  // The share of one-search sessions follows the user's own.
  const n = Math.min(sampleQueryCount(rng, targetStyle(opts.userStyle).single), max);
  if (n <= 0) return null;

  // Names this persona read about on earlier pages of this interest (round 6).
  const terms = (persona.learned?.[learnKey] || []).filter((x) => !isBlocked(x.term, blocked));
  // Repeats: people search the same thing again only so often (the user's own
  // share, userStyle.js). Without this a persona typed "kingsford" 49 times
  // in 90 days (round 6). persona.recent holds what it searched lately.
  const target = targetStyle(opts.userStyle);
  const recent = persona.recent || {};
  const seen = (q) => recent[String(q).toLowerCase()] != null;
  const again = () => rng.chance(target.repeat);
  const finish = (planned, typed0, extra = {}) => {
    const [pmin, pmax] = MODEL.pagesPerSession;
    const fragment = FRAGMENTS.on && opts.fragmentFrom ? pickFragment(rng, opts.userStyle?.fragment, FRAGMENTS.from === 'everyday' ? everydayFor(persona, data) : opts.fragmentFrom(learnKey), typed0.length) : null;
    const typed = fragment ? [fragment, ...typed0] : typed0;
    return {
      personaId: persona.id,
      personaName: persona.name,
      kind,
      label,
      learnKey,
      searched: [...new Set([...planned, ...typed].map((q) => q.toLowerCase()))],
      // What was searched, spelled right: the persona's history on the
      // interest (written.js rememberByKey), where re-finds come from.
      clean: [...new Set(typed0.filter((q) => !typos.has(q)).map((q) => q.toLowerCase()))],
      stage: kind === 'arc' ? (tail ? tail.o.stage : persona.arc.stage) : kind === 'work' ? 'work' : forcedThread ? 'thread' : null,
      // The tail's written sessions queue apart from the storyline's own
      // (written.js), while names and history stay on arc:<id>.
      ...(tail ? { afterOf: tail.o.from, writtenAs: `after:${tail.o.arcId}` } : {}),
      engineId: persona.habits.engine,
      queries: typed,
      maxPages: rng.int(pmin, pmax),
      ...(focus ? { focus } : {}),
      ...(fragment ? { fragment } : {}),
      ...extra,
    };
  };
  // Typos left in follow the user's own rate of retyped typos (round 7),
  // around the persona's typing habits. Only searches of two or more words:
  // a one-word typo gets fixed before Enter.
  const typoRate = Math.min(0.3, TYPO_SCALE * typingHabits(persona).typoRate * Math.max(0.25, Math.min(1.5, target.fix / POP_FIX)));
  // Written sessions (round 16): typos on any search of 4+ letters, one-word
  // names included (fixShare counts those too), at most at the user's own
  // rate: their retyped-typo share / TYPO_RETRY, measured on the device, never
  // blended upward with the population value; a careful typist persona goes
  // lower, never higher. The template rule above, one-word searches exempt,
  // left 1-2% of written searches with a typo. Typos are not what the judge
  // keys on (round 16: 1 of 5 typing draws passed at about this rate, and the
  // judge called the typos generated); this only keeps fakes from being
  // tidier or messier than the user.
  const ownFix = opts.userStyle?.fix != null ? opts.userStyle.fix : POP_FIX;
  const writtenTypoRate = Math.min(0.3, (ownFix / TYPO_RETRY) * Math.min(1, typingHabits(persona).typoRate / TYPO_BASE));
  const typos = new Set(); // what typeOut typed wrong, kept out of plan.clean
  const typeOut = (worded, limit, written = false) => {
    const typed = [];
    const rate = written ? writtenTypoRate : typoRate;
    for (const q of worded) {
      const fits = written ? q.replace(/[^a-z]/gi, '').length >= 4 : q.includes(' ');
      if (!fits || !rng.chance(rate)) {
        typed.push(q);
        continue;
      }
      const t = addTypo(rng, q);
      if (isBlocked(t, blocked)) { typed.push(q); continue; }
      typed.push(t);
      typos.add(t);
      // Round 7: real typos usually get a quick retry, spelled right; persona
      // typos stood alone, "as if planted".
      if (rng.chance(TYPO_RETRY) && typed.length < max) typed.push(q);
    }
    if (typed.length > limit) typed.length = limit; // a retry takes the place of a later search
    return typed;
  };
  // An account check: the persona's habitual search for each site it visits,
  // typed like a written search, then a click through to that site
  // (accountSites: lowercased search -> its site; a typo or half-typed
  // start has none, so its results get no click). Only when the caller
  // passed the user's own sites (opts.ownHosts), which accountsFor never
  // picks, so a persona never opens the user's own signed-in account;
  // without them it stops at the results.
  if (kind === 'account') {
    const qs = accountQueries(rng, accounts, persona.accountsKey || persona.id).filter((q) => !isBlocked(q, blocked)).slice(0, Math.max(1, max));
    if (!qs.length) return null;
    const sites = Object.fromEntries(qs.map((q) => [q.toLowerCase(), accounts.find((a) => a.queries.includes(q))?.host]).filter(([, h]) => h));
    return finish(qs, typeOut(qs, qs.length + 1, true), { learnKey: null, accountQueries: qs, accounts: accounts.filter((a) => a.queries.some((q) => qs.includes(q))).map((a) => a.id), maxPages: opts.ownHosts ? qs.length : 0, ...(opts.ownHosts ? { accountSites: sites } : {}) });
  }
  // A session the on-device language model wrote for this persona and
  // interest, when one is ready (engine/written.js). No template restyling,
  // but typed with the same kept typos and retries as any other search:
  // round 10's judge called the small model's searches "too tidy".
  // Re-finding (REFIND): the queued written session stays for later. Never
  // above the user's own measured repeat share, like kept typos: blended up
  // toward the population value it doubled the owner's share (round 20).
  const refindShare = Math.min(target.repeat, opts.userStyle?.repeat ?? target.repeat);
  const rounds = !!opts.refindAll;
  const back = REFIND.on && opts.refindFrom ? pickRefind(rng, opts.refindFrom(learnKey), now, refindShare, target.single, rounds) : null;
  if (back && !isBlocked(back, blocked)) {
    const k = rounds ? Math.min(sampleQueryCount(rng, target.single), Math.max(1, max)) - 1 : 0;
    const more = k > 0 && back.trim().split(/\s+/).length <= REFIND.shortWords ? pickRound(rng, opts.refindAll(), now, k, [back], [learnKey]).filter((q) => !isBlocked(q, blocked)) : [];
    const qs = [back, ...more];
    return finish(qs, typeOut(qs, qs.length + 1, true), { refind: true });
  }
  const w = opts.writtenFor?.(tail ? `after:${tail.o.arcId}` : learnKey);
  if (w) {
    const qs = w.queries.filter((q) => !isBlocked(q, blocked) && (again() || !seen(q))).slice(0, Math.max(1, max));
    // A typo's quick retry is one search more (round 21: capped at the
    // written count, the retry of a one-search session was always cut, so
    // every persona typo stood uncorrected while the user fixes theirs).
    if (qs.length) return finish(qs, typeOut(qs, qs.length + 1, true), { written: w });
  }
  const named = new Set(); // indexes of searches for a name: typed as read
  const queries = [];
  const used = new Set();
  const borrow = () => {
    const ok = again();
    let q = null;
    for (let k = 0; k < 6; k++) {
      q = namedQuery(rng, terms);
      if (ok || !seen(q)) break;
    }
    if (q) named.add(queries.length);
    return q;
  };
  // Out of fresh searches: null, and the session ends early instead of
  // retyping a phrase it already searched (round 7: "anime streaming" five
  // times in a month).
  const take = (pool) => {
    const ok = again();
    const fresh = pool.filter((q) => !used.has(q) && (ok || !seen(q)));
    if (!fresh.length) return terms.length ? borrow() : null;
    const q = rng.pick(fresh);
    used.add(q);
    return q;
  };
  const first = (terms.length && rng.chance(LEARN.openWith) && borrow()) || take(pools.current);
  if (!first) return null;
  queries.push(first);
  while (queries.length < n) {
    const prev = queries[queries.length - 1];
    const t = sampleTransition(rng);
    let q;
    if (terms.length && t !== 'switchTopic' && rng.chance(LEARN.borrow)) q = borrow();
    else if (t === 'reformulate') q = take(pools.current);
    else if (t === 'specialize') {
      // Round 7: add-ons glued to any search gave "premier league table price".
      // Only add-ons that fit nearly anything; otherwise a narrower search.
      const more = rng.chance(0.5) ? withYear(prev, baseSlots) : `${prev} reddit`;
      // "... reddit" on a third of specialising steps at most: the judge read a
      // search followed by the same search plus "reddit" as a template (round 7).
      q = !rng.chance(SPECIALIZE_SUFFIX) || !natural(more, baseSlots) ? take(pools.narrower) : more;
    } else if (t === 'generalize') {
      const words = prev.split(' ');
      // Drop a leading modifier, never the head noun at the end (round 7: the
      // judge saw "sheet pan chicken" -> "sheet pan" as backwards refinement).
      q = words.length > 2 && PREFIXES.includes(words[0].toLowerCase()) && rng.chance(0.6) ? words.slice(1).join(' ') : take(pools.broader);
    } else q = take(switchPool);
    if (!q || isBlocked(q, blocked)) q = take(pools.current);
    if (!q || isBlocked(q, blocked)) break;
    queries.push(q);
  }
  // Question forms, one-word searches and capitals follow how the user
  // types (userStyle.js), with each persona a little above or below.
  const style = persona.habits.style || {};
  const oneWordRate = Math.min(0.7, target.oneWord * (0.6 + Math.max(0, (style.shorten ?? 0.42) - 0.3) * 3.2));
  const lowerRate = Math.min(1, Math.max(0, target.lower + ((style.dropWord ?? 0.1) - 0.1) * 0.5));
  const worded = queries.map((q, i) => {
    // Names keep their capitals more often than other searches (round 7:
    // "every flagged line is all lowercase", even "ina garten").
    if (named.has(i)) return rng.chance(lowerRate * NAME_LOWER) ? q.toLowerCase() : q;
    let r = restyle(rng, q, { ...style, question: 0 }, baseSlots);
    // One-word searches are names of things (round 5: last words of
    // templates gave "thick", "care", "beginners"): the topic's own nouns.
    // Round 6: a real person's shortest searches are mostly names (a show, a
    // product, a site), so they come from names read on pages when there are any.
    if (rng.chance(oneWordRate)) {
      const ok = again();
      const short = terms.filter((x) => x.term.split(' ').length <= 2 && (ok || !seen(x.term)));
      const hs = heads.filter((x) => ok || !seen(x));
      if (short.length && rng.chance(LEARN.shortFromNames)) {
        const t = rng.weighted(short, (x) => x.n + 1).term;
        return rng.chance(lowerRate * NAME_LOWER) ? t.toLowerCase() : t;
      }
      // Without names, a bare category noun ("wine", "feeder") only half as
      // often: the judge read them as catalogue words, not a person's (round 7).
      else if (rng.chance(HEADS_WITHOUT_NAMES)) {
        if (hs.length) r = rng.pick(hs);
        else if (heads.length && ok) r = rng.pick(heads);
      }
    }
    if (rng.chance(lowerRate)) r = r.toLowerCase();
    if (!natural(r, { ...baseSlots, city2: persona.arc?.slots?.city2 })) r = natural(q, baseSlots) ? q : r;
    return isBlocked(r, blocked) ? q : r;
  });
  // The same search twice in one session only as a typo retry ("yoga" three
  // times in two minutes, round 7): repeats fall back to the planned search.
  const finals = new Set();
  for (let i = 0; i < worded.length; i++) {
    const k = worded[i].toLowerCase();
    if (finals.has(k) && !finals.has(queries[i].toLowerCase())) worded[i] = queries[i];
    finals.add(worded[i].toLowerCase());
  }
  const typed = typeOut(worded, n);
  // A long session can run out of fresh searches: drop exact repeats rather
  // than type the same thing three times ("cura settings" x3, round 7).
  for (let i = typed.length - 1; i > 0; i--) if (typed.slice(0, i).some((x) => x.toLowerCase() === typed[i].toLowerCase())) typed.splice(i, 1);

  return finish(queries, typed);
}

export function searchUrl(engines, engineId, query) {
  const e = engines.find((x) => x.id === engineId) || engines[0];
  return e.url.replace('{q}', encodeURIComponent(query).replace(/%20/g, '+'));
}
