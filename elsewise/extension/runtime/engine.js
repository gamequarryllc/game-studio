// The runner: decides when a persona is awake, runs its session in the noise
// window, and runs the measurement readers on schedule. Runs inside the
// extension's background worker; all state is persisted after every step so
// the worker can be stopped and restarted at any time.
// SPDX-License-Identifier: GPL-3.0-or-later

import { api } from './api.js';
import { loadData } from './data.js';
import { extractNames, rememberNames, rememberSearches, borrowFromPage, caseLike } from '../engine/learn.js';
import { getSettings, updateState, updateMeasurement, read, emptyState, emptyMeasurement, log, localDate, bumpDaily, INTENSITY } from './store.js';
import { ensureNoiseWindow, getNoise, navigateNoise, showIdle, IDLE_URL, matchOwnSize, canSearchLikeAddressBar, searchNoise, isNoiseTab } from './noiseWindow.js';
import { isPublicWebUrl } from '../engine/publicUrl.js';
import { ADDRESS_BAR, chooseEntry, defaultMatches, engineForUrl } from '../engine/entry.js';
import { cleanHistory, measureUserStyle, accountSiteVisits } from './history.js';
import { makeRng, randomSeed } from '../engine/rng.js';
import { MODEL, sampleDwellSeconds, scrollPlan, sampleSerpClicks, clickWeights, retypedTypo } from '../engine/behavior.js';
import { generatePersona, evolvePersona, isRetired, describePersona, typingHabits, regionCities, accountArcIds, leaveJob, takeJob, oneJobFor, leaveInterest, takeInterest, ACCOUNTS, leaveAccounts, takeAccounts, accountHosts, accountHostOf, ownAccountHosts, noteAccountVisit } from '../engine/personas.js';
import { samplePace, pointerHabits, readingPointerPlan } from '../engine/humanInput.js';
import { SUGGEST, suggestPrefix, pickSuggestion, readSuggestionsInPage } from '../engine/suggest.js';
import { dailyBudget, drawDay, sessionChance, noiseWeek } from '../engine/volume.js';
import { dailyMinutes, dayMinutes, minutesAllowStart } from '../engine/budget.js';
import { planDay, planSession, searchUrl, styleHours, THREADS } from '../engine/planner.js';
import { blockedTermList, urlMatches, isBlocked, tokens } from '../engine/text.js';
import { sampleAdsInFrame } from '../content/ads.js';
import { trustedAvailable, click as trustedClick, wheel as trustedWheel, hover as trustedHover, type as trustedType, detach as trustedDetach } from './trustedInput.js';
import { captureThumb } from './thumbs.js';
import { userIdleMs, nativeConnected, sendNative } from './native.js';
import { writtenKey, peekWritten, dropWritten, wantedTasks, markPending, pruneWritten, rememberByKey, rememberYear, yearHistory, countSitting, refindHistory, refindAllHistory } from '../engine/written.js';
import { writerStyle, hostLabels, targetStyle } from '../engine/userStyle.js';
import { refreshThreads, nextVisit, threadPlanTasks, takeVisit, dueThread, dayEnd, hostChance } from '../engine/threads.js';
import { sampleQueryCount } from '../engine/behavior.js';

const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const rng = makeRng(randomSeed());

function token() {
  return Math.random().toString(36).slice(2) + Date.now().toString(36);
}


/** Reasons the computer says we should rest (from the background app). */
export function pauseReasons(state, now = Date.now()) {
  const c = state.conditions || {};
  if (!c.native || now - c.at > 3 * MIN) return [];
  const r = [];
  if (c.onBattery) r.push('Battery low (20% or less)');
  if (c.metered) r.push('Metered connection');
  if (c.cpuHigh) r.push('Computer is busy');
  if (c.fullscreen) r.push('A full-screen app is open');
  if (c.inCall) r.push('Microphone in use (call?)');
  return r;
}

function blockedFor(data, settings) {
  return blockedTermList(data.guardrails, settings.extraBlocked);
}

function allInjectedLabels(state) {
  const set = new Set();
  for (const p of [...state.personas, ...state.retired]) (p.injectedLabels || []).forEach((l) => set.add(l));
  return [...set];
}

function baselineLabels(measurement) {
  return Object.values(measurement.baseline || {}).flatMap((b) => b.topics || []);
}

/** Personas the user hasn't paused: the only ones that plan or ask the writer. */
export const activePersonas = (personas = []) => personas.filter((p) => !p.paused);

/** Ad labels of the topics the user marked "Not this topic". Empty by default. */
export function avoidedLabels(data, settings) {
  const ids = settings.avoidTopics || [];
  if (!ids.length) return [];
  return data.topics.filter((t) => ids.includes(t.id)).flatMap((t) => [t.label, ...(t.adLabels || [])]);
}

// ---------------------------------------------------------------- personas

const timeZone = () => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    return null;
  }
};

async function maintainPersonas(settings, data, now) {
  const measurement = await read('measurement', emptyMeasurement);
  // "Not this topic" (settings.avoidTopics, topic ids) joins the real labels:
  // no new interests or storylines pick them, and held ones are dropped.
  const avoidLabels = [...baselineLabels(measurement), ...avoidedLabels(data, settings)];
  const blocked = blockedFor(data, settings);
  const logs = [];
  const st0 = await read('state', emptyState);
  // Searches the personas made (lowercased, last 90 days): never counted as yours.
  const noise = new Set([...st0.personas, ...st0.retired, ...(st0.threads || []), ...(st0.pastThreads || [])].flatMap((p) => Object.entries(p.recent || {}).filter(([, at]) => now - at < 90 * DAY).map(([q]) => q)));
  const userStyle = await measureUserStyle(st0.installedAt, st0.userStyle, now, data.topics, noise);
  const userTopics = userStyle?.topics || [];
  const tz = timeZone();
  await updateState((s) => {
    if (userStyle && userStyle !== s.userStyle) s.userStyle = userStyle;
    // Round 5: personas made before "alternative selves" (unrelated lives,
    // any city, a storyline on day one) are replaced once.
    if (!s.personasV5) {
      s.personasV5 = true;
      if (s.personas.length) {
        for (const p of s.personas) s.retired.push(slim(p));
        logs.push({ type: 'persona', text: `Replaced ${s.personas.length} personas with ones that live in your region and start near your own interests` });
        s.personas = [];
      }
    }
    // Round 16 (Alex's decision): personas start on the user's own interests
    // and drift away. Personas made before that start somewhere else, so they
    // are replaced once. New installs already start this way.
    if (!s.personasV6) {
      s.personasV6 = true;
      const madeBefore = s.personas.filter((p) => !(p.interests || []).some((it) => it.tier === 'own'));
      if (madeBefore.length && madeBefore.length === s.personas.length) {
        for (const p of s.personas) s.retired.push(slim(p));
        logs.push({ type: 'persona', text: `Replaced ${s.personas.length} personas with ones that start on your own interests and drift away slowly` });
        s.personas = [];
      }
    }
    // Round 7: one account lives in one place. Personas each had their own
    // city in the user's region, and an AI judge caught one account searching
    // locally in four cities. All personas share one home area now.
    if (!s.homeCity) s.homeCity = rng.weighted(regionCities(data.population, tz));
    for (const p of s.personas) if (p.city !== s.homeCity) p.city = s.homeCity;
    const want = Math.min(6, Math.max(1, settings.personaCount | 0 || 2));
    for (const p of s.personas) {
      const takenArcIds = s.personas.filter((x) => x !== p && x.arc).map((x) => x.arc.arcId);
      const usedArcIds = accountArcIds(s.personas, s.retired, now);
      for (const e of evolvePersona(p, data, { now, rng, blocked, avoidLabels, takenArcIds, usedArcIds, userTopics })) logs.push({ type: 'persona', personaId: p.id, text: e });
    }
    const keep = [];
    for (const p of s.personas) {
      if (isRetired(p, now)) {
        s.retired.push(slim(p));
        leaveJob(p, data, (s.freedJobs ||= [])); // round 40 (WORK on only)
        leaveInterest(p, (s.freedInterests ||= [])); // round 45 (LASTING on only)
        if (ACCOUNTS.on) leaveAccounts(p, (s.freedAccounts ||= [])); // round 44: its accounts go to the next persona
        logs.push({ type: 'persona', personaId: p.id, text: `${p.name} retired after ${Math.round((now - p.createdAt) / DAY)} days${p.paused ? '. It was paused; the new persona that takes over is running' : ''}` });
      } else keep.push(p);
    }
    s.personas = keep;
    while (s.personas.length > want) {
      const p = s.personas.pop();
      s.retired.push(slim(p));
      logs.push({ type: 'persona', personaId: p.id, text: `${p.name} retired (fewer personas in settings)` });
    }
    while (s.personas.length < want) {
      const p = generatePersona(data, {
        now,
        timeZone: tz,
        homeCity: s.homeCity,
        userTopics,
        userAgeBand: settings.ageBand || null,
        avoidLabels,
        blocked,
        takenNames: s.personas.map((x) => x.name),
        takenArcIds: s.personas.filter((x) => x.arc).map((x) => x.arc.arcId),
        replacement: (s.retired?.length || 0) > 0, // OWN_ONCE (round 60, off): only install-time personas open on the user's topics
      });
      takeJob(p, (s.freedJobs ||= []));
      s.installJob = oneJobFor(p, data, s.installJob || null); // round 58 / ONE_FRAME (both off): one job per account
      takeInterest(p, data, (s.freedInterests ||= []), { now, blocked, avoidLabels, userTopics });
      if (ACCOUNTS.on) takeAccounts(p, (s.freedAccounts ||= []));
      s.personas.push(p);
      logs.push({ type: 'persona', personaId: p.id, text: `New persona: ${describePersona(p, data)}` });
    }
    if (s.retired.length > 200) s.retired.splice(0, s.retired.length - 200);
    // THREADS (off until the search gate passes): the account's long threads,
    // only with the writer on (their searches come from its larger model).
    if (THREADS.on && settings.writer && s.personas.length) {
      const ended = (s.threads || []).filter((x) => x.until <= now);
      // An ended thread's searches stay 90 days, so they are never counted as yours.
      for (const th of ended) (s.pastThreads ||= []).push({ root: th.root, recent: th.recent || {} });
      s.pastThreads = (s.pastThreads || []).filter((x) => Object.values(x.recent).some((at) => now - at < 90 * DAY)).slice(-50);
      const r = refreshThreads(s.threads, {
        data, rng, now, userTopics, blocked, ageBand: s.personas[0]?.ageBand,
        avoid: s.personas.flatMap((p) => (p.interests || []).map((i) => i.topicId)), first: !s.threadsMade, made: s.threadsMade || 0,
      });
      for (const th of r.threads.slice((s.threads || []).length - ended.length)) logs.push({ type: 'persona', text: `A new long-running interest starts: ${th.label}` });
      s.threads = r.threads;
      s.threadsMade = r.made;
    }
  });
  for (const l of logs) await log(l);
}

function slim(p) {
  // Its searches from the last 90 days stay, so they are never counted as yours (history.js).
  const recent = Object.fromEntries(Object.entries(p.recent || {}).filter(([, at]) => Date.now() - at < 90 * DAY));
  // A storyline still running at retirement counts as lived (accountArcIds).
  const pastArcs = [...(p.pastArcs || []), ...(p.arc ? [p.arc.arcId] : [])];
  // Its last year of searches per interest stay too, so later personas'
  // written searches avoid them (round 61, written.js rememberYear).
  const now = Date.now();
  const year = Object.fromEntries([...new Set([...Object.keys(p.byKey || {}), ...Object.keys(p.wrote || {})])]
    .map((k) => [k, yearHistory(p, k).map(([q, at]) => [q, at || p.recent?.[q] || now])]));
  const wrote = rememberYear(year, null, [], now);
  return { id: p.id, name: p.name, age: p.age, lifeStage: p.lifeStage, createdAt: p.createdAt, retiredAt: now, injectedLabels: p.injectedLabels, pastArcs, recent, wrote };
}

/**
 * Gradual onset (rule P3): noise ramps from a quarter of the chosen volume
 * to all of it over 14 to 28 days (drawn per install), so a profile never
 * changes overnight. "Run a session now" is not affected.
 */
export function rampFactor(ramp, now) {
  if (!ramp) return 1;
  const t = Math.min(1, Math.max(0, (now - ramp.start) / (ramp.days * DAY)));
  return 0.25 + 0.75 * t;
}

/** Local midnight of a plan day ('YYYY-MM-DD', store.js localDate). */
function dayStartOf(key) {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d).getTime();
}

async function ensureDayPlan(settings, now, limitsTotal = 60) {
  await updateState((s) => {
    if (!s.ramp) s.ramp = { start: now, days: rng.int(14, 28) };
    const today = localDate(now);
    const midnight = new Date(now);
    midnight.setHours(0, 0, 0, 0);
    const isWeekend = [0, 6].includes(midnight.getDay());
    if (!s.dayPlan || s.dayPlan.date !== today) {
      // A day's plan runs from the persona's waking hour into the small hours
      // of the next day (planner.js planDay), so the sittings planned for
      // after midnight carry into the new plan, each keeping its own plan day
      // (`day`). The judged years ran them; until 2026-12-24 the app dropped
      // them here, so it never searched between midnight and morning.
      const carried = (s.dayPlan?.items || []).filter((i) => !i.done && i.at > now - 90 * MIN).map((i) => ({ ...i, day: i.day || s.dayPlan.date }));
      s.dayPlan = { date: today, items: carried, planned: [] };
    }
    if (!s.counters || s.counters.date !== today) {
      // Today's search budget: grows from your own rate (engine/volume.js).
      // Round 37 knob (off): the noise's own active and quiet weeks.
      if (settings.volume !== 'max') s.noiseWeek = noiseWeek(rng, s.noiseWeek, Math.floor((now - s.installedAt) / (7 * DAY)), s.userStyle?.weeks);
      const mean = Math.min(limitsTotal, dailyBudget(settings.volume, s.userStyle?.perDay, s.installedAt, now, limitsTotal) * (s.noiseWeek?.factor ?? 1));
      const budget = settings.volume === 'max' ? limitsTotal : drawDay(rng, mean, s.userStyle?.dispersion);
      // One activity budget for everything personas do (engine/budget.js):
      // your own active minutes, grown like the search budget, and busy or
      // quiet with the same day draw.
      const minutes = dayMinutes(dailyMinutes(settings.volume, s.userStyle?.activity?.minutesPerDay, s.installedAt, now), budget, mean);
      s.counters = { date: today, searches: {}, total: 0, budget, budgetMean: mean, minutes, minutesUsed: 0 };
    }
    // A persona paused by the user plans nothing; the day's budget is shared,
    // so the others pick up its share. No rng draw for it.
    const live = new Set(s.personas.filter((p) => !p.paused).map((p) => p.id));
    s.dayPlan.items = s.dayPlan.items.filter((i) => live.has(i.personaId));
    for (const p of s.personas) {
      if (p.paused || s.dayPlan.planned.includes(p.id)) continue;
      const starts = planDay(p, midnight.getTime(), rng, { intensity: (INTENSITY[settings.intensity] ?? 1) * rampFactor(s.ramp, now), isWeekend, hours: styleHours(s.userStyle) });
      for (const at of starts) if (at > now) s.dayPlan.items.push({ personaId: p.id, at, done: false, day: today });
      s.dayPlan.planned.push(p.id);
    }
    s.dayPlan.items.sort((a, b) => a.at - b.at);
  });
}

// ---------------------------------------------------------------- tick

/** Called every minute by an alarm. */
export async function tick(opts = {}) {
  const now = Date.now();
  const settings = await getSettings();
  const data = await loadData();
  let state = await read('state', emptyState);

  const paused = !settings.enabled || settings.pausedUntil > now;
  const reasons = pauseReasons(state, now);
  if (paused || reasons.length) {
    if (state.session) await endSession(paused ? 'paused' : reasons[0]);
    // Remember why due slots are waiting, for the dashboard's plan. Display
    // only: a slot still runs if the pause ends within 90 minutes.
    const why = !settings.enabled ? 'Turned off' : settings.pausedUntil > now ? 'Paused by you' : reasons[0];
    if ((state.dayPlan?.items || []).some((i) => !i.done && i.at <= now && i.heldBy !== why)) {
      await updateState((s) => {
        for (const i of s.dayPlan?.items || []) if (!i.done && i.at <= now) i.heldBy = why;
      });
    }
    return;
  }

  if (state.session) {
    const s = state.session;
    if (s.waitUntil && now >= s.waitUntil) await afterPage({ kind: s.step, url: s.currentUrl }, null);
    else if (now - s.lastProgressAt > s.timeoutMs) {
      await log({ type: 'session', personaId: s.personaId, text: 'A page did not finish in time; moving on' });
      await afterPage({ kind: s.step, url: s.currentUrl }, null);
    }
    return;
  }

  // The day-0 snapshot comes first: no persona exists and no noise is made
  // before it, so personas can steer clear of your real interests.
  const measurement = await read('measurement', emptyMeasurement);
  const due = readersDue(data, measurement, now);
  if (due.length) {
    await startMeasurement(due, settings);
    return;
  }
  if (measurement.baselineState !== 'done') return;

  await maintainPersonas(settings, data, now);
  await ensureDayPlan(settings, now, data.guardrails.limits.maxSearchesPerDayTotal);
  await askWriter(settings, data, now);

  state = await read('state', emptyState);
  // THREADS.embed: a visit waiting on its host sitting runs 20-90 s after the
  // host ends. One that can't run in time (paused, asleep) is dropped; its
  // thread stays due, so a later sitting takes it.
  const ta = state.threadAfter;
  if (ta && (ta.at != null ? now >= ta.at : now - ta.hostAt > 3 * HOUR)) {
    // Taken once: the minute tick and the visit's own alarm can both get here.
    const mine = await updateState((s) => {
      if (s.threadAfter?.root !== ta.root || s.threadAfter?.hostAt !== ta.hostAt) return false;
      s.threadAfter = null;
      return true;
    });
    if (mine && ta.at != null && now - ta.at < 10 * MIN && (await runThreadAfter(ta, settings, data, now))) return;
  }
  const item = await nextDueItem(now);
  if (!item) return;

  // Your own activity changes nothing: personas keep their own pace, so
  // their timing doesn't depend on you. The window opens behind yours.

  const persona = state.personas.find((p) => p.id === item.personaId);
  if (!persona) return;
  const limits = data.guardrails.limits;
  const usedPersona = state.counters?.searches?.[persona.id] || 0;
  const usedTotal = state.counters?.total || 0;
  const budget = state.counters?.budget ?? limits.maxSearchesPerDayTotal;
  // "Run a session now" is your own request, so it isn't held to the volume budget.
  // The budget decides whether a session starts, not how long it runs: a
  // session cut to one search by the budget reads as a lone drip (round 7).
  // A day that overshoots is rare and small (sessions average 1.5 searches).
  const searchesLeft = Math.min(limits.maxSearchesPerPersonaPerDay - usedPersona, limits.maxSearchesPerDayTotal - usedTotal);
  // Spread a small budget over the day instead of spending it on the first sessions.
  const sessionsLeft = (state.dayPlan?.items || []).filter((i) => !i.done).length;
  const overMinutes = !minutesAllowStart(state.counters?.minutesUsed, state.counters?.minutes);
  const skipForVolume = !opts.immediate && (overMinutes || !rng.chance(sessionChance(budget - usedTotal, sessionsLeft, budget / Math.max(1, state.counters?.budgetMean || 0))));
  const engineRest = state.backoff?.[persona.habits.engine] > now;

  const userStyle = state.userStyle;
  // ACCOUNTS: the provider sites you go to yourself, which personas never
  // pick; null (no click-through) when the history can't be read.
  const ownHosts = ACCOUNTS.on && !engineRest && !skipForVolume ? await ownAccountsNow(state, data, now) : null;
  const writtenFor = settings.writer ? (learnKey) => peekWritten(state.written, writtenKey(persona.id, learnKey), now) : null;
  const refindFrom = (learnKey) => refindHistory(persona, learnKey);
  const refindAll = () => refindAllHistory(persona);
  // THREADS: a due thread takes this sitting's place, or (THREADS.embed,
  // round 77) is searched right after it, which runs as usual; with the
  // shape on, a day holds one thread at most (as simulate.mjs).
  // A sitting belongs to its plan's day, also after midnight (ensureDayPlan).
  const dayOf = item.day || state.dayPlan?.date || localDate(now);
  const threadCan = !engineRest && !skipForVolume && THREADS.on && settings.writer && !state.threadAfter && !(THREADS.embed > 0 && state.threadDay === dayOf);
  // A thread is due for the whole of its plan day, and each sitting of that
  // day takes it with threads.js hostChance, so any of the day's sittings is
  // about as likely, as in the judged years; a sitting you ask for ("Run a
  // session now") takes it at once. Its searches and minutes count against
  // today's budget like any sitting's.
  const dueBy = dayEnd(dayStartOf(dayOf));
  const dueTh = threadCan ? dueThread(state.threads, dueBy) : null;
  const dayLeft = (state.dayPlan?.items || []).filter((i) => !i.done && (i.day || state.dayPlan.date) === dayOf).length;
  const hostHere = !!dueTh && (opts.immediate || rng.chance(hostChance(dayLeft, budget - usedTotal, budget / Math.max(1, state.counters?.budgetMean || 0))));
  const embedAfter = hostHere && THREADS.embed > 0 && rng.chance(THREADS.embed) ? dueTh : null;
  const visit = hostHere && !embedAfter ? threadVisit(state, persona, data, settings, now, searchesLeft, userStyle, dueBy) : null;
  const plan = engineRest || skipForVolume ? null : visit ? visit.plan : planSession(persona, data, rng, { now, blocked: blockedFor(data, settings), searchesLeft, userStyle, writtenFor, writtenOnly: !!(writtenFor && state.writerStatus?.available), refindFrom, refindAll, ...(ownHosts ? { ownHosts } : {}), fragmentFrom: (key) => [...(persona.learned?.[key] || []).map((x) => x.term), ...(persona.regulars || []).flatMap((r) => hostLabels(r.url))], burst: (state.counters?.budget || 0) / Math.max(1, state.counters?.budgetMean || 0) });
  await updateState((s) => {
    const it = s.dayPlan.items.find((i) => i.personaId === item.personaId && i.at === item.at);
    if (it) {
      it.done = true;
      // What became of the slot, for the dashboard's plan (display only).
      it.outcome = plan ? 'ran' : skipForVolume ? (overMinutes ? 'budget' : 'volume') : engineRest ? 'rest' : 'none';
    }
  });
  if (!plan) return;
  await updateState((s) => {
    if (visit || embedAfter) s.threadDay = dayOf;
    // The thread's visit waits for this sitting to end (endSession).
    if (embedAfter) s.threadAfter = { root: embedAfter.root, personaId: persona.id, hostAt: now, at: null };
    if (visit) {
      afterThreadVisit(s, visit, now, now);
      return;
    }
    const p = s.personas.find((x) => x.id === plan.personaId);
    if (p) {
      p.recent = rememberSearches(p.recent, plan.searched, now);
      p.byKey = rememberByKey(p.byKey, plan.learnKey, plan.clean || plan.searched);
      p.wrote = rememberYear(p.wrote, plan.learnKey, plan.clean || plan.searched, now);
      p.sittings = countSitting(p.sittings, plan.learnKey);
      if (plan.focus) p.focus = plan.focus;
    }
    if (plan.written) s.written = dropWritten(s.written || {}, writtenKey(plan.personaId, plan.writtenAs || plan.learnKey), plan.written);
  });
  // The alarm fires on the minute; start a few seconds later so session
  // starts don't line up with a fixed period (rule T1).
  if (!opts.immediate) await new Promise((r) => setTimeout(r, rng.int(0, 20000)));
  const again = await read('state', emptyState);
  if (again.session) return;
  await startSession(plan, settings, data);
}

/**
 * THREADS: when one of the account's threads is due and its plan has
 * searches left, this sitting becomes a visit to it: the persona sits as it
 * would, on the thread's topic, with the plan's next searches. A copy of the
 * persona plans it, so its own interests and history stay as they were.
 * -> { plan, root, left } or null (the sitting runs as usual).
 */
export function threadVisit(state, persona, data, settings, now, searchesLeft, userStyle, dueBy = now) {
  const th = dueThread(state.threads, dueBy);
  if (!th) return null;
  const { queries, plan: left } = takeVisit(th.plan, Math.min(Math.max(1, searchesLeft), Math.max(1, sampleQueryCount(rng, targetStyle(userStyle).single))));
  if (!queries.length) return null;
  const key = `topic:${th.topicId}`;
  const clone = { ...structuredClone(persona), recent: {}, learned: { ...(persona.learned || {}), [key]: th.learned || [] } };
  const plan = planSession(clone, data, rng, { now, blocked: blockedFor(data, settings), searchesLeft, userStyle, kind: 'thread', thread: { topicId: th.topicId }, tails: false, writtenOnly: true, writtenFor: (k) => (k === key ? { queries } : null) });
  return plan ? { plan: { ...plan, threadRoot: th.root }, root: th.root, left } : null;
}

/**
 * A thread visit leaves the persona as it was; the thread keeps its own
 * searches (never counted as yours) and its place in the plan. Its next
 * visit counts from `from`, the sitting it took or followed.
 */
export function afterThreadVisit(s, visit, now, from) {
  const th = (s.threads || []).find((x) => x.root === visit.root);
  if (!th) return;
  th.plan = visit.left;
  th.next = nextVisit(from, rng);
  th.recent = rememberSearches(th.recent, visit.plan.searched, now);
}

/** THREADS.embed: the visit that follows its host sitting (tick). -> ran? */
async function runThreadAfter(ta, settings, data, now) {
  const state = await read('state', emptyState);
  const persona = state.personas.find((p) => p.id === ta.personaId);
  const th = (state.threads || []).find((x) => x.root === ta.root);
  if (!persona || !th || !THREADS.on || !settings.writer || state.backoff?.[persona.habits.engine] > now) return false;
  const limits = data.guardrails.limits;
  const searchesLeft = Math.min(limits.maxSearchesPerPersonaPerDay - (state.counters?.searches?.[persona.id] || 0), limits.maxSearchesPerDayTotal - (state.counters?.total || 0));
  // The thread its host took (tick): due on the host's plan day.
  const visit = threadVisit({ ...state, threads: [th] }, persona, data, settings, now, searchesLeft, state.userStyle, Infinity);
  if (!visit) return false;
  await updateState((s) => afterThreadVisit(s, visit, now, ta.hostAt));
  if ((await read('state', emptyState)).session) return true;
  await startSession(visit.plan, settings, data);
  return true;
}

// Ask the background app's on-device writer for sessions ahead of time, so a
// session never waits on the model (engine/written.js).
const ASK_EVERY = 15 * MIN;
async function askWriter(settings, data, now) {
  const state = await read('state', emptyState);
  if (!settings.writer || !nativeConnected() || !state.writerStatus?.available) return;
  if (now - (state.written?.lastAsk || 0) < ASK_EVERY) return;
  const written = pruneWritten(state.written || {}, state.personas.map((p) => p.id), now);
  const others = [...state.personas, ...(state.retired || [])]; // round 61: every persona's last year is avoided
  const tasks = wantedTasks(activePersonas(state.personas), data, rng, now, written, { userStyle: state.userStyle, others }).slice(0, 24);
  const style = writerStyle(state.userStyle);
  // THREADS: a thread's whole plan is asked for once, ahead of its first visit.
  const lead = activePersonas(state.personas)[0];
  const threads = THREADS.on && lead && state.writerStatus?.threads ? threadPlanTasks(state.threads, `${lead.name}, ${lead.age}, ${lead.lifeStage}`, rng, now, { single: targetStyle(state.userStyle).single, pending: written.pending }) : [];
  if (tasks.length || threads.length) sendNative({ type: 'write', tasks, style, ...(threads.length ? { threads } : {}) });
  await updateState((s) => {
    s.written = { ...markPending(written, [...tasks, ...threads], now), lastAsk: now };
  });
}

async function nextDueItem(now) {
  let found = null;
  await updateState((s) => {
    if (!s.dayPlan) return;
    for (const it of s.dayPlan.items) {
      if (it.done) continue;
      if (it.at < now - 90 * MIN) {
        it.done = true; // missed (computer asleep, or paused too long): skip
        it.outcome = it.heldBy ? 'paused' : 'missed';
      }
      else if (it.at <= now && !found) found = { ...it };
    }
  });
  return found;
}

// ---------------------------------------------------------------- sessions

const ACCOUNT_REREAD_MS = DAY;
/**
 * The provider sites (accounts.json) you visit yourself: read from your
 * browser history once a day, leaving out the visits the noise tab made
 * (state.accountVisits). Only those site names are kept, nothing else of
 * your history. Null if the history can't be read.
 */
async function ownAccountsNow(state, data, now) {
  const kept = state.ownAccounts;
  if (kept && now - kept.at < ACCOUNT_REREAD_MS) return new Set(kept.hosts);
  const visits = await accountSiteVisits(accountHosts(data), now);
  if (!visits) return null;
  const hosts = [...ownAccountHosts(visits, state.accountVisits)];
  await updateState((s) => {
    s.ownAccounts = { at: now, hosts };
  });
  return new Set(hosts);
}

async function startSession(plan, settings, data) {
  const noise = await ensureNoiseWindow(settings.watchMode);
  if (settings.watchMode) await matchOwnSize(noise);
  const now = Date.now();
  const session = {
    id: token(),
    kind: 'noise',
    personaId: plan.personaId,
    personaName: plan.personaName,
    label: plan.label,
    learnKey: plan.learnKey || null,
    ...(plan.threadRoot ? { threadRoot: plan.threadRoot } : {}),
    written: !!plan.written,
    pageNames: [],
    queries: plan.queries,
    ...(plan.clean ? { clean: plan.clean } : {}),
    ...(plan.fragment ? { fragment: plan.fragment } : {}),
    engineId: plan.engineId,
    qi: 0,
    pagesLeft: plan.maxPages,
    accountSites: plan.accountSites || null,
    serpClicksLeft: 0,
    step: 'serp',
    depth: 0,
    serpUrl: null,
    openedHosts: [],
    tabId: noise.tabId,
    token: null,
    awaitingPage: true,
    startedAt: now,
    lastProgressAt: now,
    timeoutMs: 4 * MIN,
    visited: [],
  };
  await updateState((s) => {
    s.session = session;
    bumpDaily(s, 'sessions');
  });
  await log({ type: 'session', personaId: plan.personaId, sessionId: session.id, label: plan.label, text: `${plan.personaName} woke up: ${plan.label}${plan.written ? ' (searches written on this computer)' : ''}` });
  const persona = (await read('state', emptyState)).personas.find((p) => p.id === plan.personaId);
  const regs = (persona?.regulars || []).filter((r) => isPublicWebUrl(r.url) && !isBlocked(r.url, blockedFor(data, settings)) && !urlMatches(r.url, data.guardrails.neverFollowUrl.patterns));
  if (regs.length && rng.chance(REGULARS.visitChance)) {
    const visit = rng.weighted(regs, (r) => r.n);
    // Read the site first; the session's searches come after it, or not at all.
    await updateState((s) => {
      if (s.session?.id !== session.id) return;
      Object.assign(s.session, { step: 'read', depth: 0, qi: -1, pagesLeft: Math.max(1, s.session.pagesLeft - 1), awaitingPage: true });
      if (!rng.chance(REGULARS.searchAfterVisit)) s.session.queries = [];
    });
    await log({ type: 'session', personaId: plan.personaId, sessionId: session.id, text: `${plan.personaName} went back to ${hostOf(visit.url)}`, url: visit.url });
    await navigateIfCurrent(session.id, session.tabId, visit.url);
    return;
  }
  await search(session, data);
}

/**
 * Run a script in the noise tab, and only there (metric M8): the session's
 * tab id alone isn't proof, so it is checked again right before.
 */
async function noiseScript(tabId, details) {
  if (!(await isNoiseTab(tabId))) throw new Error('not the noise tab');
  return api.scripting.executeScript({ ...details, target: { ...details.target, tabId } });
}

/** Navigate only if this session is still the running one. */
async function navigateIfCurrent(sessionId, tabId, url) {
  const st = await read('state', emptyState);
  if (st.session?.id !== sessionId) return false;
  return navigateNoise(tabId, url);
}

/** Can this session start a search the way the address bar does? */
function addressBarOk(state, engineId) {
  return ADDRESS_BAR.on && canSearchLikeAddressBar() && defaultMatches(state.searchDefault, engineId, Date.now());
}

async function search(session, data) {
  if (!session) return;
  const current = await read('state', emptyState);
  if (current.session?.id !== session.id) return; // ended (paused, closed) meanwhile
  const q = session.queries[session.qi];
  const url = searchUrl(data.engines, session.engineId, q);
  // Most searches start in the address bar (entry.js); real-input mode can
  // also type on the engine's home page, or refine on the results page.
  const engine = data.engines.find((e) => e.id === session.engineId);
  const canType = !!engine?.home && (await trustedAvailable());
  const entry = chooseEntry(rng, { typed: canType, refine: !!session.refineHere, barOk: addressBarOk(current, session.engineId), ownShare: current.userStyle?.entry?.share ?? null });
  const typed = entry === 'home' || entry === 'refine';
  await updateState((s) => {
    if (!s.session || s.session.id !== session.id) return;
    s.session.step = typed ? 'home' : 'serp';
    s.session.entry = entry;
    s.session.serpUrl = typed || entry === 'bar' ? null : url;
    // An account check opens the site it searched for, once; nothing else.
    s.session.serpClicksLeft = session.accountSites ? (session.accountSites[String(q).toLowerCase()] ? 1 : 0) : retypedTypo(q, session.queries[session.qi + 1], session.clean, session.fragment) ? 0 : sampleSerpClicks(rng, clickWeights(current.userStyle));
    s.session.awaitingPage = true;
    s.session.lastProgressAt = Date.now();
    s.session.waitUntil = null;
    s.counters.searches[session.personaId] = (s.counters.searches[session.personaId] || 0) + 1;
    s.counters.total++;
    bumpDaily(s, 'searches');
  });
  await log({ type: 'search', personaId: session.personaId, sessionId: session.id, query: q, text: `${session.personaName} ${typed ? 'typed' : 'searched'} "${q}"${entry === 'bar' ? ' (address bar)' : ''}`, url });
  if (entry === 'refine') {
    // No navigation: run the search-box step on the results page we're on.
    const tab = await api.tabs.get(session.tabId).catch(() => null);
    if (tab?.url) return onTabComplete(session.tabId, tab.url);
  }
  if (entry === 'bar') return searchBarIfCurrent(session.id, session.tabId, q, url);
  await navigateIfCurrent(session.id, session.tabId, typed ? engine.home : url);
}

/** The address-bar search, or the results address if the browser refuses. */
async function searchBarIfCurrent(sessionId, tabId, q, fallback) {
  const st = await read('state', emptyState);
  if (st.session?.id !== sessionId) return false;
  try {
    if (await searchNoise(tabId, q)) return true;
  } catch {
    // the browser refused; fall through
  }
  await updateState((x) => {
    if (x.session?.id === sessionId) Object.assign(x.session, { entry: 'url', serpUrl: fallback });
  });
  return navigateIfCurrent(sessionId, tabId, fallback);
}

/**
 * An address-bar search landed. Learn which engine the browser searches
 * with by default. If it isn't this persona's engine, the persona searches
 * its own engine instead (and keeps doing so until a re-check), so the
 * search lands where the persona's habits say.
 */
async function afterAddressBar(s, url, data) {
  const landed = engineForUrl(data.engines, url) || 'other';
  await updateState((st) => {
    st.searchDefault = { engine: landed, at: Date.now() };
    if (st.session?.id === s.id) st.session.entry = 'bar-done';
  });
  if (landed === s.engineId) return false;
  await log({ type: 'session', personaId: s.personaId, text: `Your browser's default search engine isn't ${s.engineId}; searching ${s.engineId} directly` });
  const q = s.queries[s.qi];
  const engine = data.engines.find((e) => e.id === s.engineId);
  const typed = !!engine?.home && (await trustedAvailable());
  const fallback = searchUrl(data.engines, s.engineId, q);
  await updateState((st) => {
    if (st.session?.id !== s.id) return;
    Object.assign(st.session, { step: typed ? 'home' : 'serp', entry: typed ? 'home' : 'url', serpUrl: typed ? null : fallback, awaitingPage: true, lastProgressAt: Date.now() });
  });
  await navigateIfCurrent(s.id, s.tabId, typed ? engine.home : fallback);
  return true;
}

/** A page in the noise tab finished loading. */
export async function onTabComplete(tabId, url) {
  const state = await read('state', emptyState);
  const s = state.session;
  if (!s || tabId !== s.tabId || !s.awaitingPage) return;
  if (!url || url.startsWith(IDLE_URL()) || url === 'about:blank') return;
  if (!(await isNoiseTab(tabId))) return;
  if (s.entry === 'bar' && s.step === 'serp' && !s.serpUrl && /^https?:/.test(url)) {
    if (await afterAddressBar(s, url, await loadData())) return;
  }
  if (s.expectSerp) {
    // Coming back with Back: only the results page counts. A redirect hop
    // or anything else means Back didn't work; load the results instead.
    if (s.serpUrl && hostOf(url) !== hostOf(s.serpUrl)) return navigateIfCurrent(s.id, s.tabId, s.serpUrl);
    await updateState((st) => {
      if (st.session?.id === s.id) st.session.expectSerp = false;
    });
  }
  const data = await loadData();
  // ACCOUNTS: note the noise tab's loads on provider sites, so the history
  // read in ownAccountsNow can tell them from yours.
  const accountSite = ACCOUNTS.on && s.kind === 'noise' ? accountHostOf(url, accountHosts(data)) : null;
  if (accountSite) {
    await updateState((st) => {
      st.accountVisits = noteAccountVisit(st.accountVisits, accountSite, Date.now());
    });
  }
  const settings = await getSettings();
  const persona = state.personas.find((p) => p.id === s.personaId);
  const tk = token();
  let task;
  let waitMs;
  const trusted = s.kind === 'noise' && (await trustedAvailable());
  if (s.kind === 'measure') {
    const reader = data.readers.readers.find((r) => r.id === s.readerId);
    task = { kind: 'reader', token: tk, waitSeconds: 5, reader };
    waitMs = 60 * 1000;
  } else if (s.step === 'home') {
    const engine = data.engines.find((e) => e.id === s.engineId);
    task = { kind: 'home', token: tk, box: engine?.box || [], guard: { captcha: data.guardrails.captcha } };
    waitMs = 20 * 1000;
  } else {
    // A typed search lands on a results address we didn't build; remember it
    // so the persona can come back to the results for another click.
    if (s.step === 'serp' && !s.serpUrl && /^https?:/.test(url)) {
      await updateState((st) => {
        if (st.session?.id === s.id && !st.session.serpUrl) st.session.serpUrl = url;
      });
    }
    let dwell = sampleDwellSeconds(rng, { speed: persona?.habits.readSpeed ?? 1 });
    if (s.step === 'serp') dwell = Math.max(3, Math.round(dwell * 0.35)); // results pages are scanned, not read
    const plan = scrollPlan(rng, dwell, 8, s.step);
    // On an account check: on the results, only the site searched for; on the
    // site, no link at all (no sign-in page, no fields touched).
    const site = s.accountSites ? s.accountSites[String(s.queries[s.qi] || '').toLowerCase()] || null : null;
    const wantsLink =
      s.step === 'serp'
        ? s.serpClicksLeft > 0 && s.pagesLeft > 0
        : !s.accountSites && s.pagesLeft > 0 && s.depth < MODEL.maxLinkDepth && rng.chance(persona?.habits.followChance ?? MODEL.followLinkChance);
    // Where the pointer goes while each screen is read (humanInput.js POINTER).
    const habits = trusted && persona ? pointerHabits(makeRng(`${persona.id}:pointer`)) : null;
    task = {
      kind: s.step,
      token: tk,
      trusted,
      plan,
      pointer: habits ? { tightness: habits.tightness, steps: plan.map((p) => readingPointerPlan(rng, p.seconds * 1000, habits)) } : null,
      pick: wantsLink,
      ...(s.step === 'serp' && s.accountSites ? { onlyHosts: site ? [site] : [] } : {}),
      keywords: [...tokens(s.queries[s.qi] || ''), ...tokens(s.label || '')],
      rankWeights: MODEL.rankWeights,
      guard: {
        adClick: data.guardrails.adClickUrl.patterns,
        adAttributes: data.guardrails.adAttributes,
        neverFollow: data.guardrails.neverFollowUrl.patterns,
        blocked: blockedFor(data, settings),
        engineSkips: [...data.engineSkips, ...(s.step === 'serp' ? s.openedHosts : [])],
        captcha: data.guardrails.captcha,
      },
    };
    waitMs = plan.reduce((a, p) => a + p.seconds, 0) * 1000;
  }
  await updateState((st) => {
    if (!st.session || st.session.id !== s.id) return;
    st.session.awaitingPage = false;
    st.session.token = tk;
    st.session.currentUrl = url;
    if (st.session.step === 'serp' && !st.session.serpUrl) st.session.serpUrl = url; // typed search landed
    st.session.lastProgressAt = Date.now();
    st.session.timeoutMs = waitMs + 2 * MIN;
    st.session.waitUntil = null;
  });
  if (s.kind === 'noise' && (s.step === 'serp' || s.step === 'read')) {
    // A small picture for "What it did", once the page has drawn.
    const meta = { sessionId: s.id, personaId: s.personaId, url, kind: s.step, title: '' };
    setTimeout(async () => {
      const tab = await api.tabs.get(tabId).catch(() => null);
      await captureThumb(tabId, state.noise.windowId, { ...meta, title: (tab?.title || '').slice(0, 160) });
    }, 2500);
  }
  try {
    await noiseScript(tabId, { target: {}, files: ['content/page.js'] });
    await noiseScript(tabId, {
      target: {},
      func: (t) => {
        window.__elsewise.run(t);
        return true;
      },
      args: [task],
    });
  } catch {
    // Pages scripts cannot run on (PDFs, error pages): just "read" for the
    // dwell time, then move on.
    await updateState((st) => {
      if (st.session?.id === s.id) st.session.waitUntil = Date.now() + waitMs;
    });
  }
}

/** The page script reports back. Returns what it should do next. */
export async function onPageDone(msg, sender) {
  const state = await read('state', emptyState);
  const s = state.session;
  if (!s || sender?.tab?.id !== s.tabId || msg.token !== s.token) return { action: 'none' };
  await updateState((st) => {
    if (st.session?.id === s.id) st.session.token = null;
  });
  return afterPage(msg.result || {}, sender.tab.id);
}

async function sampleFrames(tabId, data) {
  try {
    const res = await noiseScript(tabId, { target: { allFrames: true }, func: sampleAdsInFrame, args: [data.guardrails.adClickUrl.patterns] });
    return res.flatMap((r) => r.result || []);
  } catch {
    return [];
  }
}

// Two people typing on one account at the same moment can't be one person
// (red team finding 9). Before typing, wait until the user has left the
// keyboard and mouse alone for a few seconds. Everything else keeps its
// pace. If the background app can't tell (no app, or a desktop that doesn't
// report idle time), don't wait.
export const QUIET = { needMs: 3000, maxWaitMs: 60000 };

async function waitForUserQuiet(s) {
  const until = Date.now() + QUIET.maxWaitMs;
  let waited = false;
  while (Date.now() < until) {
    const ms = await userIdleMs();
    if (ms == null || ms >= QUIET.needMs) break;
    waited = true;
    await new Promise((r) => setTimeout(r, QUIET.needMs - ms + rng.int(200, 1500)));
  }
  if (waited) await log({ type: 'session', personaId: s.personaId, text: 'Waited for you to stop typing before typing the search' });
}

// Real-input mode: the engine's home page reported its search box. Click it
// and type the query; the results page then continues as usual. Without a
// box (page changed), fall back to the address template.
async function afterHome(result, s, data, tabId) {
  const q = s.queries[s.qi];
  const fallback = searchUrl(data.engines, s.engineId, q);
  await updateState((st) => {
    if (st.session?.id !== s.id) return;
    Object.assign(st.session, { step: 'serp', awaitingPage: true, lastProgressAt: Date.now(), refineHere: false, serpUrl: result.box ? null : fallback });
  });
  if (!result.box || !(await trustedAvailable())) {
    await log({ type: 'session', personaId: s.personaId, text: result.box ? 'Real input is off; searching the normal way' : 'Search box not typed into (page hidden or box not found); searching the normal way' });
    const bar = addressBarOk(await read('state', emptyState), s.engineId);
    if (bar) {
      await updateState((st) => {
        if (st.session?.id === s.id) Object.assign(st.session, { entry: 'bar', serpUrl: null });
      });
    }
    setTimeout(() => (bar ? searchBarIfCurrent(s.id, s.tabId, q, fallback) : navigateIfCurrent(s.id, s.tabId, fallback)), 500 + Math.random() * 1500);
    return { action: 'none' };
  }
  (async () => {
    try {
      await trustedClick(tabId, result.box, result.view);
      // The persona's own typing speed, a little faster or slower this time.
      const persona = (await read('state', emptyState)).personas.find((p) => p.id === s.personaId);
      const typist = persona ? typingHabits(persona).typist : undefined;
      await waitForUserQuiet(s);
      const pace = samplePace(rng);
      const prefix = rng.chance(SUGGEST.rate) ? suggestPrefix(rng, q) : null;
      if (prefix) {
        // Type part of it, look at the box's suggestions, maybe pick one.
        await trustedType(tabId, prefix, { enter: false, typist, pace, selectAll: !!s.refineHere });
        const picked = await pickFromSuggestions(tabId, prefix, s);
        if (!picked) await trustedType(tabId, q.slice(prefix.length), { enter: true, typist, pace });
      } else {
        await trustedType(tabId, q, { enter: true, typist, pace, selectAll: !!s.refineHere });
      }
    } catch (e) {
      await log({ type: 'session', personaId: s.personaId, text: `Real input failed (${e?.message || e}); searching the normal way` });
      await updateState((st) => {
        if (st.session?.id === s.id) st.session.serpUrl = fallback;
      });
      await navigateIfCurrent(s.id, s.tabId, fallback);
    }
  })();
  return { action: 'none' };
}

// After typing part of a search: read the box's suggestion list (generic
// ARIA listbox), pick one that continues what was typed and isn't blocked,
// and click it. Returns false to keep typing instead.
async function pickFromSuggestions(tabId, prefix, s) {
  await new Promise((r) => setTimeout(r, rng.int(...SUGGEST.lookMs)));
  let found;
  try {
    const [res] = await noiseScript(tabId, { target: {}, func: readSuggestionsInPage });
    found = res?.result;
  } catch {
    return false;
  }
  const settings = await getSettings();
  const data = await loadData();
  const blocked = blockedFor(data, settings);
  const pick = pickSuggestion(rng, found?.options, prefix, (t) => isBlocked(t, blocked));
  if (!pick) return false;
  await trustedClick(tabId, pick.box, found.view);
  await updateState((st) => {
    if (st.session?.id === s.id) st.session.queries[st.session.qi] = pick.text;
  });
  await log({ type: 'session', personaId: s.personaId, text: `Picked a search suggestion (#${pick.rank + 1}): ${pick.text}` });
  return true;
}

/** Real input requested by the page script in the noise tab (wheel or click). */
export async function onInput(msg, sender) {
  const state = await read('state', emptyState);
  const s = state.session;
  const tabId = sender?.tab?.id;
  if (!s || s.kind !== 'noise' || tabId !== s.tabId || !(await trustedAvailable())) return { ok: false };
  const view = { w: Math.max(1, Number(msg.view?.w) || 1), h: Math.max(1, Number(msg.view?.h) || 1) };
  try {
    if (msg.op === 'hover' && msg.box) await trustedHover(tabId, { x: +msg.box.x, y: +msg.box.y, w: +msg.box.w, h: +msg.box.h }, view);
    else if (msg.op === 'wheel') await trustedWheel(tabId, Math.max(-5000, Math.min(5000, Number(msg.dy) || 0)), view);
    else if (msg.op === 'click' && msg.box) {
      // Only links that already passed the guardrails get here: the click
      // target is the URL afterPage approved, rechecked by the page script,
      // and once more at the click point just before the button goes down
      // (trustedInput.js: a page could move the link or cover it meanwhile).
      if (!s.clickUrl || !isPublicWebUrl(s.clickUrl)) return { ok: false };
      await trustedClick(tabId, { x: +msg.box.x, y: +msg.box.y, w: +msg.box.w, h: +msg.box.h }, view, { link: s.clickUrl });
    } else return { ok: false };
    return { ok: true };
  } catch (e) {
    return { ok: false, error: String(e?.message || e) };
  }
}

/**
 * Every address the noise tab reaches is checked, not only the ones we
 * navigate to: a click or a redirect that lands on an ad-click or
 * never-follow address stops the session and counts as a safety incident.
 */
export async function onNoiseUrl(tabId, url) {
  const state = await read('state', emptyState);
  const s = state.session;
  if (!s || s.kind !== 'noise' || tabId !== s.tabId || !/^https?:/.test(url || '')) return;
  if (!isPublicWebUrl(url)) {
    // A redirect to your own computer or local network: stop and leave it
    // (endSession sends the tab back to the idle page). The address itself
    // isn't kept, it may name a device of yours.
    await updateState((st) => {
      st.safety.incidents = [...(st.safety.incidents || []), { at: Date.now(), kind: 'local-network address' }].slice(-100);
    });
    await log({ type: 'safety', personaId: s.personaId, text: 'Landed on a local-network address; stopped the session' });
    await endSession('guardrail');
    return;
  }
  const data = await loadData();
  const g = data.guardrails;
  const ad = urlMatches(url, g.adClickUrl.patterns);
  if (!ad && !urlMatches(url, g.neverFollowUrl.patterns)) return;
  await updateState((st) => {
    st.safety.incidents = [...(st.safety.incidents || []), { at: Date.now(), kind: ad ? 'ad-click address' : 'blocked address', url }].slice(-100);
  });
  await log({ type: 'safety', personaId: s.personaId, text: `Landed on a ${ad ? 'ad-click' : 'blocked'} address; stopped the session`, url });
  await endSession('guardrail');
}

async function afterPage(result, tabId) {
  const data = await loadData();
  const settings = await getSettings();
  let state = await read('state', emptyState);
  const s = state.session;
  if (!s) return { action: 'none' };

  if (s.kind === 'measure') return afterReader(result, s, data);

  const ads = [...(result.ads || []), ...(tabId != null ? await sampleFrames(tabId, data) : [])];
  const seen = new Set();
  const uniqueAds = ads.filter((a) => {
    const k = `${a.domain}|${a.text}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  if (uniqueAds.length) {
    await updateMeasurement((m) => {
      for (const a of uniqueAds) m.adSamples.push({ at: Date.now(), text: a.text, domain: a.domain, personaId: s.personaId });
      if (m.adSamples.length > 5000) m.adSamples.splice(0, m.adSamples.length - 5000);
    });
  }
  await updateState((st) => {
    if (st.session?.id !== s.id) return;
    if (result.url) st.session.visited.push(result.url);
    st.session.lastProgressAt = Date.now();
    bumpDaily(st, 'pages');
    if (result.bytes) bumpDaily(st, 'bytes', result.bytes);
  });
  if (result.kind === 'read' && result.page && s.learnKey) {
    // Round 6: remember the names this page keeps mentioning, to search later.
    const names = extractNames({ ...result.page, host: hostOf(result.url) }, blockedFor(data, settings));
    if (names.length) {
      await updateState((st) => {
        const th = s.threadRoot ? (st.threads || []).find((x) => x.root === s.threadRoot) : null;
        const p = th ? null : st.personas.find((x) => x.id === s.personaId);
        if (th) th.learned = rememberNames({ [s.learnKey]: th.learned || [] }, s.learnKey, names, Date.now())[s.learnKey] || th.learned;
        if (p) p.learned = rememberNames(p.learned, s.learnKey, names, Date.now());
        if (st.session?.id === s.id) st.session.pageNames = [...(st.session.pageNames || []), ...names].slice(-12);
      });
    }
  }
  if (result.kind === 'read' && result.url) {
    await log({ type: 'page', personaId: s.personaId, sessionId: s.id, title: result.title || '', text: `${s.personaName} read "${result.title || result.url}"`, url: result.url });
  }

  if (result.captcha) {
    // Never solve or evade a bot check: stop, log it, rest the engine a day.
    await updateMeasurement((m) => {
      m.captchas.push({ at: Date.now(), engine: s.engineId, url: result.url });
    });
    await updateState((st) => {
      st.backoff[s.engineId] = Date.now() + DAY;
      bumpDaily(st, 'captchas');
    });
    await log({ type: 'captcha', personaId: s.personaId, text: `Bot check on ${hostOf(result.url)}. Stopped and resting ${s.engineId} for a day.`, url: result.url });
    await endSession('bot check');
    return { action: 'none' };
  }

  if (s.step === 'home') return afterHome(result, s, data, tabId);

  const picked = result.picked?.url;
  const g = data.guardrails;
  const safe = (u) => {
    if (!isPublicWebUrl(u)) return 'guard';
    if (urlMatches(u, g.adClickUrl.patterns)) return 'ad';
    if (urlMatches(u, g.neverFollowUrl.patterns) || isBlocked(`${u} ${result.picked?.text || ''}`, blockedFor(data, settings))) return 'guard';
    return 'ok';
  };

  state = await read('state', emptyState);
  const cur = state.session;
  if (!cur || cur.id !== s.id) return { action: 'none' };

  if (picked) {
    const verdict = safe(picked);
    if (verdict !== 'ok') {
      await updateState((st) => {
        if (verdict === 'ad') st.safety.adLinksRefused++;
        else st.safety.guardrailSkips++;
      });
    } else if (cur.step === 'serp' && cur.serpClicksLeft > 0 && cur.pagesLeft > 0) {
      await updateState((st) => {
        Object.assign(st.session, { step: 'read', depth: 0, awaitingPage: true, lastProgressAt: Date.now() });
        st.session.serpClicksLeft--;
        st.session.pagesLeft--;
        st.session.openedHosts.push(hostOf(picked));
        st.session.clickUrl = picked;
      });
      return { action: (await trustedAvailable()) ? 'click' : 'go', url: picked };
    } else if (cur.step === 'read' && cur.pagesLeft > 0 && cur.depth < MODEL.maxLinkDepth) {
      await updateState((st) => {
        Object.assign(st.session, { depth: st.session.depth + 1, awaitingPage: true, lastProgressAt: Date.now() });
        st.session.pagesLeft--;
        st.session.clickUrl = picked;
      });
      return { action: (await trustedAvailable()) ? 'click' : 'go', url: picked };
    }
  }

  // Back to the results for another click?
  if (cur.step === 'read' && cur.serpClicksLeft > 0 && cur.pagesLeft > 0 && cur.serpUrl) {
    // People press Back to return to the results (the page comes back from
    // history), they don't load the results again. If Back lands anywhere
    // else, or nothing happens, fall back to loading the results address.
    const steps = (cur.depth || 0) + 1;
    await updateState((st) => {
      Object.assign(st.session, { step: 'serp', awaitingPage: true, expectSerp: true, lastProgressAt: Date.now(), waitUntil: null });
    });
    setTimeout(async () => {
      const st = await read('state', emptyState);
      if (st.session?.id !== cur.id) return;
      const ok = await noiseScript(cur.tabId, { target: {}, func: (n) => history.go(-n), args: [steps] })
        .then(() => true)
        .catch(() => false);
      if (!ok) return navigateIfCurrent(cur.id, cur.tabId, cur.serpUrl);
      setTimeout(async () => {
        const st2 = await read('state', emptyState);
        if (st2.session?.id === cur.id && st2.session.expectSerp && st2.session.awaitingPage) navigateIfCurrent(cur.id, cur.tabId, cur.serpUrl);
      }, 8000);
    }, 800 + Math.random() * 2000);
    return { action: 'none' };
  }

  // Next query, or done.
  const limits = data.guardrails.limits;
  const usedTotal = state.counters?.total || 0;
  const usedPersona = state.counters?.searches?.[cur.personaId] || 0;
  const more = cur.qi + 1 < cur.queries.length && cur.pagesLeft > 0 && usedTotal < limits.maxSearchesPerDayTotal && usedPersona < limits.maxSearchesPerPersonaPerDay;
  if (more) {
    // Still on the results page: the next search is typed into its own box,
    // the way people refine a query, instead of starting from the home page.
    const onSerp = cur.step === 'serp' && !!cur.serpUrl && hostOf(cur.currentUrl || '') === hostOf(cur.serpUrl);
    await updateState((st) => {
      st.session.qi++;
      // A written session can switch to a name it just read about (learn.js).
      if (st.session.written) {
        const p = st.personas.find((x) => x.id === st.session.personaId);
        const searched = new Set([...Object.keys(p?.recent || {}), ...st.session.queries.slice(0, st.session.qi)].map((q) => String(q).toLowerCase()));
        const name = borrowFromPage(makeRng(randomSeed()), st.session.pageNames, searched);
        if (name) st.session.queries[st.session.qi] = caseLike(name, st.session.queries[st.session.qi]);
      }
      st.session.awaitingPage = true;
      st.session.refineHere = onSerp;
      st.session.lastProgressAt = Date.now();
    });
    const next = await read('state', emptyState);
    setTimeout(() => search(next.session, data), 2000 + Math.random() * 6000);
    return { action: 'none' };
  }
  await endSession('done');
  return { action: 'none' };
}

// Persona "regular sites" (red team finding 3): real interests come with
// sites people return to for weeks. Each persona remembers the sites it
// read (not search engines) and sometimes starts a session by going
// straight back to one.
export const REGULARS = { keep: 8, visitChance: 0.3, searchAfterVisit: 0.5 };

export function addRegulars(list, urls, skips, now) {
  const out = (list || []).map((r) => ({ ...r }));
  for (const u of urls) {
    let origin;
    try {
      const x = new URL(u);
      if (!isPublicWebUrl(x.href) || skips.some((k) => (x.hostname + x.pathname).includes(k))) continue;
      origin = x.origin + '/';
    } catch {
      continue;
    }
    const r = out.find((e) => e.url === origin);
    if (r) {
      r.n++;
      r.last = now;
    } else out.push({ url: origin, n: 1, last: now });
  }
  return out.sort((a, b) => b.n - a.n || b.last - a.last).slice(0, REGULARS.keep);
}

async function rememberSites(ended) {
  const data = await loadData();
  await updateState((st) => {
    const p = st.personas.find((x) => x.id === ended.personaId);
    if (p) p.regulars = addRegulars(p.regulars, ended.visited, data.engineSkips, Date.now());
  });
}

export const THREAD_AFTER = 'elsewise-thread-after';
export async function endSession(reason) {
  const settings = await getSettings();
  let ended = null;
  let afterAt = null;
  await updateState((st) => {
    ended = st.session;
    st.session = null;
    // THREADS.embed: the thread waiting on this sitting comes 20-90 s after it ends.
    const ta = st.threadAfter;
    if (ended?.kind === 'noise' && !ended.threadRoot && ta && ta.at == null && ta.personaId === ended.personaId) afterAt = ta.at = Date.now() + rng.int(20000, 90000);
    // Persona time counts against today's activity budget (engine/budget.js).
    if (ended?.kind === 'noise' && ended.startedAt) {
      const min = Math.max(0, (Date.now() - ended.startedAt) / 60000);
      if (st.counters?.date === localDate()) st.counters.minutesUsed = (st.counters.minutesUsed || 0) + min;
      bumpDaily(st, 'minutes', min);
    }
  });
  if (!ended) return;
  // The minute tick is too coarse for a 20-90 s pause (alarms fire 30 s out at the soonest).
  if (afterAt) await api.alarms.create(THREAD_AFTER, { when: afterAt }).catch(() => {});
  if (ended.tabId != null) await trustedDetach(ended.tabId);
  if (ended.kind === 'noise') await rememberSites(ended).catch(() => {});
  let removed = 0;
  if (settings.cleanHistory && ended.visited.length) {
    const urls = [...ended.visited];
    if (ended.serpUrl) urls.push(ended.serpUrl);
    removed = await cleanHistory(urls, ended.startedAt);
  }
  await showIdle();
  const who = ended.kind === 'measure' ? 'Measurement' : `${ended.personaName}'s session`;
  const extra = removed ? `; removed ${removed} noise pages from local history` : '';
  await log({ type: 'session', personaId: ended.personaId, text: `${who} ended (${reason})${extra}` });
}

/**
 * The browser started (or Elsewise was installed or updated). Tab and window
 * ids start again after a restart, so the stored noise window may now be the
 * id of one of your tabs: forget it, and end any session left over from
 * before. The session's minutes count only up to its last progress.
 */
export async function forgetNoiseWindow(reason) {
  await updateState((st) => {
    st.noise = { windowId: null, tabId: null };
    const s = st.session;
    if (s?.startedAt) s.startedAt = Date.now() - Math.max(0, (s.lastProgressAt || s.startedAt) - s.startedAt);
  });
  await endSession(reason);
}

export async function onNoiseTabClosed(tabId) {
  const state = await read('state', emptyState);
  if (tabId !== state.noise.tabId) return;
  await updateState((st) => {
    st.noise = { windowId: null, tabId: null };
  });
  if (state.session) await endSession('noise window closed');
}

// ---------------------------------------------------------------- measurement

function readersDue(data, m, now) {
  const every = (data.readers.scheduleDays || 7) * DAY;
  return data.readers.readers.filter((r) => !m.lastRun[r.id] || now - m.lastRun[r.id] >= every || (m.baselineState !== 'done' && !m.lastRun[r.id])).map((r) => r.id);
}

// "Run a session now": pulls today's next planned session forward rather
// than adding one, so daily volume stays what the personas would do anyway.
export async function runSessionNow() {
  const now = Date.now();
  const settings = await getSettings();
  const state = await read('state', emptyState);
  const measurement = await read('measurement', emptyMeasurement);
  if (!settings.enabled || settings.pausedUntil > now) return { ok: false, reason: 'Elsewise is turned off or paused' };
  const reasons = pauseReasons(state, now);
  if (reasons.length) return { ok: false, reason: `Resting: ${reasons[0].toLowerCase()}` };
  if (state.session) return { ok: false, reason: 'A session is already running' };
  if (measurement.baselineState !== 'done') return { ok: false, reason: 'The day-0 snapshot has to finish first' };
  const data = await loadData();
  await ensureDayPlan(settings, now, data.guardrails.limits.maxSearchesPerDayTotal);
  let name = null;
  await updateState((s) => {
    const items = (s.dayPlan?.items || []).filter((i) => !i.done).sort((a, b) => a.at - b.at);
    let it = items[0];
    const active = s.personas.filter((p) => !p.paused);
    if (!it && active.length) {
      // Today's plan is used up: add one session for a random persona.
      it = { personaId: rng.pick(active).id, at: now, done: false };
      s.dayPlan.items.push(it);
    }
    if (!it) return;
    it.at = now - 1000;
    name = s.personas.find((p) => p.id === it.personaId)?.name || 'a persona';
  });
  if (!name) return { ok: false, reason: 'No personas yet' };
  await log({ type: 'session', text: `Run now: ${name}'s next session moved to now` });
  await tick({ immediate: true });
  return { ok: true, name };
}

/** Noise has run on at most one calendar day (today), so day 0 can still be retaken. */
export function canRetakeBaseline(state) {
  const days = Object.entries(state.daily || {}).filter(([, d]) => d.sessions > 0).map(([k]) => k);
  return days.length === 0 || (days.length === 1 && days[0] === localDate(Date.now()));
}

/**
 * Clean interface labels out of every stored read with the current reader
 * config (runs at startup, so a readers.json fix applies to old reads too).
 */
export async function cleanStoredReads() {
  const data = await loadData();
  const cfg = Object.fromEntries(data.readers.readers.map((r) => [r.id, r]));
  await updateMeasurement((m) => {
    for (const [id, b] of Object.entries(m.baseline || {})) if (cfg[id]) b.topics = dropInterfaceLabels(b.topics, cfg[id]);
    for (const s of m.snapshots || []) if (cfg[s.readerId]) s.topics = dropInterfaceLabels(s.topics, cfg[s.readerId]);
  });
}

export async function runMeasurementNow({ retake = false } = {}) {
  const state = await read('state', emptyState);
  if (state.session) return false;
  if (retake) {
    if (!canRetakeBaseline(state)) return false;
    await updateMeasurement((m) => {
      m.baseline = {};
      m.snapshots = [];
      m.lastRun = {};
      m.readerStatus = {};
      m.baselineState = 'pending';
    });
    await log({ type: 'measure', text: 'Retaking the day-0 snapshot' });
  }
  const data = await loadData();
  await startMeasurement(data.readers.readers.map((r) => r.id), await getSettings());
  return true;
}

async function startMeasurement(readerIds, settings) {
  const data = await loadData();
  const noise = await ensureNoiseWindow(settings.watchMode);
  const now = Date.now();
  const session = {
    id: token(),
    kind: 'measure',
    personaName: 'Measurement',
    queue: readerIds.slice(1),
    readerId: readerIds[0],
    step: 'reader',
    tabId: noise.tabId,
    token: null,
    awaitingPage: true,
    startedAt: now,
    lastProgressAt: now,
    timeoutMs: 3 * MIN,
    visited: [],
  };
  await updateState((s) => {
    s.session = session;
  });
  await log({ type: 'measure', text: 'Reading your ad profiles (runs in the noise window)' });
  const reader = data.readers.readers.find((r) => r.id === session.readerId);
  await navigateNoise(noise.tabId, reader.url);
}

// Same normalisation as content/page.js.
const readerNorm = (t) => String(t || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();

// A day-0 snapshot taken before readers.json learned about some interface
// label keeps that label as a "topic". Each read cleans it with the current
// reader config, so a reader fix also fixes the stored baseline.
export function dropInterfaceLabels(topics, cfg) {
  const boiler = new Set((cfg.boilerplate || []).map(readerNorm));
  const marks = (cfg.itemFollowedBy || []).map(readerNorm);
  return (topics || []).filter((t) => {
    const n = readerNorm(t);
    return !boiler.has(n) && !marks.some((m) => n.startsWith(m));
  });
}

async function afterReader(result, s, data) {
  const now = Date.now();
  const r = result.reader || { ok: false, status: 'no_result', note: result.error || 'The page did not load in time' };
  const state = await read('state', emptyState);
  const noiseHasRun = Object.values(state.daily || {}).some((d) => d.sessions > 0);
  await updateMeasurement((m) => {
    m.lastRun[s.readerId] = now;
    m.readerStatus[s.readerId] = { status: r.status, note: r.note || '', at: now };
    m.snapshots.push({ readerId: s.readerId, at: now, ok: !!r.ok, status: r.status, note: r.note || '', topics: r.topics || [] });
    if (m.snapshots.length > 400) m.snapshots.splice(0, m.snapshots.length - 400);
    if (r.ok && !m.baseline[s.readerId]) m.baseline[s.readerId] = { at: now, topics: r.topics, lateStart: noiseHasRun };
    const cfg = data.readers.readers.find((x) => x.id === s.readerId);
    if (m.baseline[s.readerId] && cfg) m.baseline[s.readerId].topics = dropInterfaceLabels(m.baseline[s.readerId].topics, cfg);
  });
  await updateState((st) => {
    if (st.session?.id === s.id && result.url) st.session.visited.push(result.url);
  });
  const label = data.readers.readers.find((x) => x.id === s.readerId)?.label || s.readerId;
  await log({ type: 'measure', text: r.ok ? `${label}: read ${r.topics.length} topics` : `${label}: not available (${r.note || r.status})` });

  if (s.queue.length) {
    const nextId = s.queue[0];
    await updateState((st) => {
      Object.assign(st.session, { readerId: nextId, queue: s.queue.slice(1), awaitingPage: true, lastProgressAt: Date.now() });
    });
    const reader = data.readers.readers.find((x) => x.id === nextId);
    setTimeout(() => navigateIfCurrent(s.id, s.tabId, reader.url), 1500);
    return { action: 'none' };
  }
  await updateMeasurement((m) => {
    m.baselineState = 'done';
  });
  await endSession('done');
  return { action: 'none' };
}

// ---------------------------------------------------------------- dashboard requests

export async function vetoPersona(personaId) {
  await updateState((s) => {
    const p = s.personas.find((x) => x.id === personaId);
    if (!p) return;
    s.personas = s.personas.filter((x) => x.id !== personaId);
    s.retired.push(slim(p));
    if (s.dayPlan) s.dayPlan.items = s.dayPlan.items.filter((i) => i.personaId !== personaId);
  });
  await log({ type: 'persona', personaId, text: 'You replaced a persona; a new one will be generated' });
  const state = await read('state', emptyState);
  if (state.session?.personaId === personaId) await endSession('persona replaced');
  await maintainPersonas(await getSettings(), await loadData(), Date.now());
}

/**
 * Pause or resume one persona (user action). Refused when it would leave no
 * persona running. Resuming plans its remaining slots for today.
 */
export async function setPersonaPaused(personaId, paused) {
  let result = { ok: false, reason: 'No such persona' };
  await updateState((s) => {
    const p = s.personas.find((x) => x.id === personaId);
    if (!p) return;
    if (paused && !s.personas.some((x) => x.id !== personaId && !x.paused)) {
      result = { ok: false, reason: 'At least one persona has to keep running. Pause Elsewise instead.' };
      return;
    }
    if (paused) p.paused = true;
    else delete p.paused;
    if (s.dayPlan) {
      s.dayPlan.items = s.dayPlan.items.filter((i) => i.personaId !== personaId || i.done);
      s.dayPlan.planned = (s.dayPlan.planned || []).filter((id) => id !== personaId);
    }
    result = { ok: true, name: p.name };
  });
  if (!result.ok) return result;
  await log({ type: 'persona', personaId, text: paused ? `You paused ${result.name}; the others share its time` : `You resumed ${result.name}` });
  const state = await read('state', emptyState);
  if (paused && state.session?.personaId === personaId) await endSession('persona paused');
  if (!paused) {
    const data = await loadData();
    await ensureDayPlan(await getSettings(), Date.now(), data.guardrails.limits.maxSearchesPerDayTotal);
  }
  return result;
}

/** Mark a topic "Not this topic" (or undo). Applied at the next persona upkeep, run now. */
export async function setTopicAvoided(topicId, avoid) {
  const settings = await getSettings();
  const cur = new Set(settings.avoidTopics || []);
  if (avoid) cur.add(topicId);
  else cur.delete(topicId);
  const next = { ...settings, avoidTopics: [...cur] };
  await api.storage.local.set({ settings: next });
  await maintainPersonas(next, await loadData(), Date.now());
  return { ok: true };
}

export async function correctLabel(topicKey, label) {
  await updateMeasurement((m) => {
    if (label === 'auto') delete m.corrections[topicKey];
    else m.corrections[topicKey] = label;
  });
}

/**
 * Per reader: last status, topic counts and a few topics from the latest
 * good read, for `elsewise-app status` (a local file on this computer only).
 * Lets a first live run on a real account be checked without opening the
 * dashboard (readers are text-based, so interface words leaking in as topics
 * is the failure to look for).
 */
export function readerReport(measurement) {
  const out = {};
  for (const [id, st] of Object.entries(measurement?.readerStatus || {})) {
    const snaps = (measurement.snapshots || []).filter((x) => x.readerId === id);
    const good = snaps.filter((x) => x.ok);
    const last = good[good.length - 1];
    out[id] = {
      status: st.status,
      note: st.note || '',
      at: st.at || null,
      reads: snaps.length,
      goodReads: good.length,
      baselineTopics: measurement.baseline?.[id]?.topics?.length ?? null,
      lastTopics: last ? last.topics.length : null,
      sample: last ? last.topics.slice(0, 12) : [],
    };
  }
  return out;
}

export async function statusSummary() {
  const state = await read('state', emptyState);
  const measurement = await read('measurement', emptyMeasurement);
  const settings = await getSettings();
  const now = Date.now();
  const today = state.daily?.[localDate(now)] || {};
  const reasons = pauseReasons(state, now);
  return {
    type: 'status',
    running: !!state.session,
    activity: state.session ? `${state.session.personaName}: ${state.session.label || 'measuring'}` : null,
    paused: !settings.enabled || settings.pausedUntil > now || reasons.length > 0,
    pauseReason: !settings.enabled ? 'Turned off' : settings.pausedUntil > now ? 'Paused by you' : reasons[0] || null,
    personas: state.personas.length,
    pagesToday: today.pages || 0,
    searchesToday: today.searches || 0,
    readers: readerReport(measurement),
    at: now,
  };
}

export { allInjectedLabels, baselineLabels };

function hostOf(u) {
  try {
    return new URL(u).hostname;
  } catch {
    return '';
  }
}
