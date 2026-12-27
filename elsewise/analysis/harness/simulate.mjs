// Run the real persona generator offline and write what it would search,
// one JSON record per query, for the adversary harness. Uses the same
// engine code as the extension (personas, storylines, day plans, sessions,
// wording, clicks and dwell); only the browser is missing.
//
//   node analysis/harness/simulate.mjs --installs 40 --days 56 --out personas.jsonl [--user-style style.json]
// SPDX-License-Identifier: GPL-3.0-or-later
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeRng, hashString } from '../../extension/engine/rng.js';
import { makeData, generatePersona, evolvePersona, isRetired, typingHabits, ALT_SELF, DRIFT, regionCities, accountArcIds, WORK, leaveJob, takeJob, ACCOUNTS, leaveAccounts, takeAccounts, LASTING, leaveInterest, takeInterest, AFTER, oneJobFor, CONCENTRATE, OWN_ONCE, THREAD_TOPICS, ONE_FRAME } from '../../extension/engine/personas.js';
import { typingPlan, samplePace } from '../../extension/engine/humanInput.js';
import { planDay, planSession, ownedThreads, FOCUS, HOUR_FIT, ARC, RETURNS, FLATTEN, THREADS, THREAD_SHAPE, styleHours } from '../../extension/engine/planner.js';
import { countSitting } from '../../extension/engine/written.js';
import { rememberNames, rememberSearches, LEARN } from '../../extension/engine/learn.js';
import { sampleSerpClicks, pickRank, sampleDwellSeconds, MODEL, CLICKS, clickWeights } from '../../extension/engine/behavior.js';
import { blockedTermList } from '../../extension/engine/text.js';
import { refreshThreads, nextVisit, threadPlanTasks, hostChance, THREAD_PLACE, placeSlot } from '../../extension/engine/threads.js';
import { targetStyle } from '../../extension/engine/userStyle.js';
import { dailyBudget, drawDay, sessionChance, followFactor, noiseWeek, VOLUME } from '../../extension/engine/volume.js';
import { dailyMinutes, dayMinutes, minutesAllowStart } from '../../extension/engine/budget.js';

const here = dirname(fileURLToPath(import.meta.url));
const dataDir = join(here, '..', '..', 'extension', 'data');
const json = (n) => JSON.parse(readFileSync(join(dataDir, n), 'utf8'));
const args = Object.fromEntries(process.argv.slice(2).reduce((a, v, i, all) => (v.startsWith('--') ? [...a, [v.slice(2), all[i + 1]]] : a), []));
const installs = +(args.installs || 40);
const days = +(args.days || 56);
const seed0 = +(args.seed || 1);
const out = args.out || 'personas.jsonl';
const start = Date.parse(args.start || '2026-01-05T00:00:00');
// --user-style FILE: the four averages from userStyle.measureStyle, as the extension measures them from history.
let userStyle = args['user-style'] ? JSON.parse(readFileSync(args['user-style'], 'utf8')) : null;
let userTopics = userStyle?.topics || [];
// --style-schedule FILE: research only (round 29). The app re-reads your style
// every 30 days (runtime/history.js STYLE_REFRESH_MS) and, for a thin history,
// counts your own searches since install (register: pace-after-install). A
// JSON list of styles, each with "from" (an ISO time); each day uses the last
// one that has started. The first replaces --user-style. Persona lines then
// carry the wording numbers of that day's style, so the writer (writer.py
// bench) and typing (type.mjs) follow it as the app would.
const schedule = args['style-schedule'] ? JSON.parse(readFileSync(args['style-schedule'], 'utf8')).map((x) => ({ ...x, fromMs: Date.parse(x.from) })).sort((a, b) => a.fromMs - b.fromMs) : null;
const styleOn = (t) => schedule.filter((x) => x.fromMs <= t).pop() || schedule[0];
// --follow-own FILE --follow on: research only (round 30). FILE = the user's own
// searches per local day since install ({"YYYY-MM-DD": n}), as local history
// would show them; the day's budget scales with the last VOLUME.follow.days
// days of them (engine/volume.js followFactor).
const ownPerDay = args['follow-own'] ? JSON.parse(readFileSync(args['follow-own'], 'utf8')) : null;
if (args.follow === 'on') VOLUME.follow.on = true;
// --arc-share X: research only (round 33). Share of sessions a running storyline takes (planner.js ARC.share).
if (args['arc-share'] != null) ARC.share = Number(args['arc-share']);
// --weeks: research only (round 37). The noise's own active and quiet weeks (volume.js VOLUME.weeks), from the style's measured weeks.
if (args.weeks === 'on' || args.weeks === true) VOLUME.weeks.on = true;
const localDay = (t) => new Date(t).toLocaleDateString('en-CA', { timeZone });
const ownRecent = (dayStart) => {
  if (!ownPerDay) return null;
  let n = 0;
  for (let k = 1; k <= VOLUME.follow.days; k++) n += ownPerDay[localDay(dayStart - k * DAY + 12 * 3600e3)] || 0;
  return n;
};
// --volume-scale X: bench only (round 30). Multiplies each day's search and
// minutes budget, so an arm that thins volume out (--follow on) still has
// enough sessions for the judge's fixed fake share; the judge keeps whole
// sessions at random, so the shape over time is unchanged.
const volumeScale = +(args['volume-scale'] || 1);
// --natural-end N: Natural's level after 90 days. The app ships 2 (search
// gate); every judged year up to round 85 was made at 3 and thinned to the
// fake share by the judge build, so pass --natural-end 3 to remake one.
if (args['natural-end'] != null) VOLUME.levels.natural.end = +args['natural-end'];
const WORDING = ['n', 'oneWord', 'lower', 'capFirst', 'question', 'meanWords', 'repeat', 'fix', 'single'];
const wording = (st) => Object.fromEntries(WORDING.filter((k) => st && st[k] != null).map((k) => [k, st[k]]));
const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone; // run with TZ=<zone>
// --tier-share near=0.8,medium=0.2,far=0: research only, to weigh how close personas stay.
// --names-first 1: research only. Most searches are names read on pages
// (sites, products, places), templates only as a fallback; personas have read
// a few pages per interest before their first search.
if (args['names-first']) Object.assign(LEARN, { borrow: 0.85, openWith: 0.8, shortFromNames: 0.95 });
// --camouflage 1: research only. Personas may take the user's own topics.
if (args.camouflage) ALT_SELF.camouflage = true;
// --no-own-start 1: research only. Personas don't open on the user's own topics (the pre-round-16 start).
if (args['no-own-start']) ALT_SELF.ownStart.perPersona = [0, 0];
// --persona-count A-B: research only (mix-variable sweep). Personas per install
// drawn from A..B instead of the app's 3-6. Same random draw, so the rest of
// the run stays on the same stream.
const personaRange = args['persona-count'] ? String(args['persona-count']).split('-').map(Number) : [3, 6];
if (personaRange.length === 1) personaRange.push(personaRange[0]);
// --drift X: research only. Stretches every drift clock by X (2 = half as
// fast, 0.5 = twice as fast): how long personas stay on the user's own
// interests, when near/medium/far interests start, how fast they ramp, the
// monthly add/drop. The weekly weight wobble shrinks by sqrt(X), as a random
// walk run X times slower would.
if (args.drift) {
  const x = +args.drift;
  const scale = ([a, b]) => [Math.round(a * x), Math.round(b * x)];
  ALT_SELF.ownStart.fadeDays = scale(ALT_SELF.ownStart.fadeDays);
  for (const k of Object.keys(ALT_SELF.startDays)) ALT_SELF.startDays[k] = scale(ALT_SELF.startDays[k]);
  ALT_SELF.rampDays = Math.max(1, Math.round(ALT_SELF.rampDays * x));
  DRIFT.monthlyDays = Math.max(1, Math.round(DRIFT.monthlyDays * x));
  DRIFT.weeklySigma = DRIFT.weeklySigma / Math.sqrt(x);
}
// --focus-size N / --focus-sessions A-B / --stray X: research only (FOCUS).
if (args['focus-size']) FOCUS.size = +args['focus-size'];
if (args['focus-sessions']) FOCUS.sessions = String(args['focus-sessions']).split('-').map(Number);
if (args.stray != null) FOCUS.stray = +args.stray;
// --returns on [--return-stray X]: research only (round 39, planner.js RETURNS).
if (args.returns === 'on') RETURNS.on = true;
if (args['return-stray'] != null) RETURNS.stray = +args['return-stray'];
// Personas hold a job (personas.js WORK, kept in round 40, on by default).
// --work off: control (before round 40). --work on changes nothing.
// --work-days X, --work-at X: research.
if (args.work === 'off') WORK.on = false;
if (args.work === 'on') WORK.on = true;
if (args['work-days'] != null) WORK.days = +args['work-days'];
if (args['work-at'] != null) WORK.atWork = +args['work-at'];
// --accounts on: research only (round 44, personas.js ACCOUNTS). Account
// checks come from a random stream of their own and are added beside the
// day's sittings, one chance per sitting that ran, so every other sitting
// (and the searches written for it) stays byte for byte the same. In the app
// a check takes the place of a sitting instead; the judge keeps a fixed fake
// share, so for the test the two come to the same. --accounts-share X.
const accountsOn = args.accounts === 'on';
if (args['accounts-share'] != null) ACCOUNTS.share = +args['accounts-share'];
// --lasting on: research only (round 45, personas.js LASTING). A retiring
// persona hands the interest it sat on most to its replacement. Its rows then
// carry thread: the line of the persona that first had it, so the writer
// bench continues that persona's earlier searches (skeleton.py, writer.py).
if (args.lasting === 'on') LASTING.on = true;
if (args['lasting-carry'] != null) LASTING.carry = +args['lasting-carry'];
// --after on [--after-share X] [--after-half DAYS]: research only (round 40 candidate, run as round 56, personas.js AFTER).
// Tail sittings are drawn on a stream of their own and added beside the day's
// sittings (as account checks are), so with the same seed every other sitting
// is byte for byte the same and only the tails need writing. In the app a
// tail takes the place of a sitting; here it is added, at the same share of
// all sittings (a few more sittings a year). Rows carry stage 'after' (owned)
// or 'shelved', and afterOf: the storyline's own label, so the writer bench
// continues that storyline's earlier searches (skeleton.py, writer.py).
if (args.after === 'on') AFTER.on = true;
// --one-job on: research only (round 58, personas.js WORK.oneJob). Every
// employed persona of an install holds the install's one job.
if (args['one-job'] === 'on') WORK.oneJob = true;
// --one-frame on: research only (judge set v2, personas.js ONE_FRAME). One
// household: one job, storylines any household lives, interests by topics.json
// needs. --one-frame-gear W sets the gear weight.
if (args['one-frame'] === 'on') ONE_FRAME.on = true;
if (args['one-frame-gear'] != null) ONE_FRAME.needs.gear = +args['one-frame-gear'];
// --concentrate on: research only (round 59, personas.js CONCENTRATE). Fewer,
// deeper fake themes: 2-3 interests a persona, no new ones month by month,
// a third of interest sittings return to interests already sat on.
if (args.concentrate === 'on') CONCENTRATE.on = true;
// --flatten on: research only (round 62, planner.js FLATTEN). A job, storyline
// or interest over its share of the account's sittings in the last year sits out.
if (args.flatten === 'on') FLATTEN.on = true;
// --own-once on: research only (round 60, personas.js OWN_ONCE). Only the
// personas made at install open on the user's own topics; replacements don't.
if (args['own-once'] === 'on') OWN_ONCE.on = true;
// --threads on [--thread-count N] [--thread-gap A-B]: research only (round 63,
// planner.js THREADS). The account keeps a few long-running threads; a thread
// visit is drawn on a stream of its own and takes the place of one of the
// day's sittings. The replaced sitting's rows stay in the file, marked
// "replaced" (skeleton.py fill drops them), so with the same seed every other
// sitting is byte for byte the same, keeps its session number and its written
// searches, and only the visits need writing (writer bench --reuse).
// Threads ship on (planner.js THREADS, personas.js THREAD_TOPICS.byTier), so
// a year made before the gate needs --threads off --thread-tiers off (and the
// old count/shape flags) to come out byte for byte the same.
if (args.threads === 'on') THREADS.on = true;
if (args.threads === 'off') THREADS.on = false;
if (args['thread-count'] != null) THREADS.count = +args['thread-count'];
if (args['thread-gap']) THREADS.gapDays = String(args['thread-gap']).split('-').map(Number);
if (args['thread-tiers'] === 'on') THREAD_TOPICS.byTier = true; // round 74 knob (personas.js threadTopic)
if (args['thread-tiers'] === 'off') THREAD_TOPICS.byTier = false;
// --thread-service on: research knob (personas.js THREAD_TOPICS.service), threads only on programs, apps, games and services.
if (args['thread-service'] === 'on') THREAD_TOPICS.service = true;
// --clicks own: research knob (behavior.js CLICKS), results opened per search from the user's own history (--user-style clicks), shrunk toward the population.
if (args.clicks === 'own') CLICKS.own = true;
// --thread-place any: research knob (threads.js THREAD_PLACE). A visit that shares
// a sitting goes before, inside or after its host at random instead of always after.
if (args['thread-place'] === 'any') THREAD_PLACE.any = true;
if (args['thread-shape'] === 'off') Object.assign(THREADS, { embed: 0, burst: null, staggerDays: null });
// Round 77 thread shape (planner.js THREADS.embed/burst/staggerDays): --thread-shape on takes THREAD_SHAPE;
// --thread-embed X, --thread-burst on|off and --thread-stagger A-B|off set one part each.
if (args['thread-shape'] === 'on') Object.assign(THREADS, structuredClone(THREAD_SHAPE));
if (args['thread-embed'] != null) THREADS.embed = +args['thread-embed'];
// --thread-path app: threads as the app runs them (runtime/engine.js tick): the
// first sitting after a thread is due takes it, and its searches count against
// the day's budget. Default 'day' (the judged years): each thread due today
// goes to one of the day's sittings at random after they ran, outside the budget.
const appThreads = args['thread-path'] === 'app';
// --thread-embed-from search: round 77's timing (from the host's last search), to reproduce its sims.
if (args['thread-embed-from'] === 'search') THREADS.embedFrom = 'search';
if (args['thread-burst'] === 'on') THREADS.burst = structuredClone(THREAD_SHAPE.burst);
if (args['thread-burst'] === 'off') THREADS.burst = null;
if (args['thread-burst'] && /^[\d.]+,[\d.]+,[\d.]+$/.test(String(args['thread-burst']))) { // screening: short share, long median days, sigma
  const [short, longMedian, longSigma] = String(args['thread-burst']).split(',').map(Number);
  THREADS.burst = { ...structuredClone(THREAD_SHAPE.burst), short, longMedian, longSigma };
}
if (args['thread-stagger']) THREADS.staggerDays = args['thread-stagger'] === 'off' ? null : String(args['thread-stagger']).split('-').map(Number);
// --tier-tag: analysis only. Each persona row carries the tier of its
// interest (own, near, medium, far), so the label check can tell fake
// searches that sit on the user's own topics from the rest.
const tierTag = !!args['tier-tag'];
// Product path (before ship): --thread-tasks FILE writes the plan request the app's askWriter would send for
// each thread when it starts (threads.js threadPlanTasks: estimated visits, no names read yet), from its own
// rng, so the years are unchanged. The bench's --thread-tasks writes plans from these, as the app does.
const threadTasks = args['thread-tasks'] ? [] : null;
if (args['after-share'] != null) AFTER.share = +args['after-share'];
if (args['after-half'] != null) AFTER.halfLifeDays = +args['after-half'];
// --interests A-B: research only. Interests a persona starts with (app: 5-12).
if (args.interests) ALT_SELF.interests = String(args.interests).split('-').map(Number);
// --lifetime A-B: research only. Days a persona lives before it retires (app: 60-270).
if (args.lifetime) ALT_SELF.lifetimeDays = String(args.lifetime).split('-').map(Number);
// --arcs-per-year N: research only (round 23). Life-event storylines per account per 365 days (app: no cap).
if (args['arcs-per-year'] != null) ALT_SELF.arcsPerYear = +args['arcs-per-year'];
// --move-range far|nearby: research only (round 25). Where the moving storyline goes (app: nearby since round 25).
if (args['move-range'] != null) ALT_SELF.moveRange = String(args['move-range']);
// --hour-source all|searches: research only (round 27). Which hour profile persona searches follow (app: all).
if (args['hour-source'] != null) HOUR_FIT.source = String(args['hour-source']);
if (args['tier-share']) for (const kv of args['tier-share'].split(',')) { const [k, v] = kv.split('='); ALT_SELF.tierShare[k] = +v; }

const data = makeData({ population: json('population.json'), topics: json('topics.json'), arcs: json('arcs.json'), slots: json('slots.json'), guardrails: json('guardrails.json'), engines: json('engines.json'), work: json('work.json'), everyday: json('everyday.json'), accounts: json('accounts.json') });
const blocked = blockedTermList(data.guardrails, []);
const DAY = 864e5;
// Round 6: personas pick up names from the pages they read (engine/learn.js).
// The simulator can't load pages, so it draws from a hand-written stand-in
// per interest, and each install sees a different subset, as different
// search results would show. --no-learn turns it off for comparison.
const pageNames = args['no-learn'] ? {} : JSON.parse(readFileSync(new URL('./fixtures/page_names.json', import.meta.url)));
const lines = [];
const dayStats = []; // persona minutes per day against the activity budget
let accountChecks = 0;
const tailCount = { after: 0, shelved: 0 }; // AFTER: tail sittings by kind
let carriedCount = 0; // round 45: interests handed on
const threadCount = { visits: 0, threads: 0, embedded: 0 }; // round 63 (THREADS)

for (let k = 0; k < installs; k++) {
  const install = `i${seed0 + k}`;
  const rng = makeRng(hashString(`${install}:${seed0}`));
  let personas = [];
  const retired = [];
  const ledger = []; // FLATTEN (round 62): the account's sittings, { at, key }, last year only
  const freedJobs = []; // round 40: jobs left by retired personas
  const homeCity = rng.weighted(regionCities(data.population, timeZone)); // engine.js: one home area per install
  const count = rng.int(...personaRange);
  const ramp = rng.int(14, 28);
  // Round 37: the week chain has its own random stream, so with the knob off
  // the run is byte for byte the same as before.
  const weekRng = makeRng(hashString(`${install}:${seed0}:weeks`));
  const accRng = makeRng(hashString(`${install}:${seed0}:accounts`)); // round 44
  const afterRng = makeRng(hashString(`${install}:${seed0}:after`)); // round 56
  const threadRng = makeRng(hashString(`${install}:${seed0}:threads`)); // round 63
  const taskRng = makeRng(hashString(`${install}:${seed0}:thread-tasks`)); // --thread-tasks only
  const placeRng = makeRng(hashString(`${install}:${seed0}:thread-place`)); // --thread-place any only
  const tasked = new Set();
  let threads = []; // THREADS: { topicId, label, first, next, until, root, learned }
  const freedAccounts = [];
  const freedInterests = []; // round 45
  let installJob = null; // round 58 (WORK.oneJob): the account's one job
  const lineOf = {}; // persona id -> its line in the rows (round 45 threads)
  let week = null;
  for (let d = 0; d < days; d++) {
    const dayStart = start + d * DAY;
    const dayFrom = lines.length; // round 56: tail sittings slot in among the day's rows
    if (schedule) {
      userStyle = styleOn(dayStart);
      userTopics = userStyle?.topics || [];
    }
    for (const p of personas) if (isRetired(p, dayStart)) {
      retired.push({ retiredAt: dayStart, pastArcs: [...p.pastArcs, ...(p.arc ? [p.arc.arcId] : [])] }); // engine.js slim()
      leaveJob(p, data, freedJobs); // round 40 (WORK on only)
      if (accountsOn) leaveAccounts(p, freedAccounts);
      leaveInterest(p, freedInterests); // round 45 (LASTING on only)
    }
    personas = personas.filter((p) => !isRetired(p, dayStart));
    while (personas.length < count) {
      const np = generatePersona(data, { now: dayStart, seed: rng.int(1, 2 ** 30), blocked, takenNames: personas.map((p) => p.name), timeZone, homeCity, userTopics, userAgeBand: args['age-band'], replacement: retired.length > 0 });
      takeJob(np, freedJobs);
      installJob = oneJobFor(np, data, installJob);
      if (accountsOn) takeAccounts(np, freedAccounts);
      if (takeInterest(np, data, freedInterests, { now: dayStart, blocked, userTopics })) carriedCount++;
      lineOf[np.id] = `${np.name}, ${np.age}, ${np.lifeStage}`;
      personas.push(np);
    }
    for (const p of personas) evolvePersona(p, data, { now: dayStart, rng, blocked, userTopics, takenArcIds: personas.filter((x) => x !== p && x.arc).map((x) => x.arc.arcId), usedArcIds: accountArcIds(personas, retired, dayStart) });
    if (args['names-first']) {
      for (const p of personas) {
        const keys = [...p.interests.map((i) => `topic:${i.topicId}`), ...(p.arc ? [`arc:${p.arc.arcId}`] : [])];
        for (const k of keys) if (pageNames[k] && !(p.learned?.[k]?.length)) p.learned = rememberNames(p.learned, k, rng.shuffle(pageNames[k].filter((x) => hashString(`${install}:${x}`) % 2 === 0)).slice(0, 3), dayStart);
      }
    }
    const isWeekend = [0, 6].includes(new Date(dayStart).getDay());
    const intensity = 0.25 + 0.75 * Math.min(1, d / ramp);
    // Round 7: the product's own volume model (engine/volume.js), so the judge
    // sees whole sessions on the days the product would run them, instead of
    // single searches thinned at random afterwards. --volume full = old behaviour.
    const capTotal = data.guardrails.limits.maxSearchesPerDayTotal;
    const level = args.volume || 'natural';
    week = noiseWeek(weekRng, week, Math.floor((dayStart - start) / (7 * DAY)), userStyle?.weeks);
    const mean = Math.min(capTotal, dailyBudget(level, userStyle?.perDay, start, dayStart, capTotal) * week.factor) * followFactor(ownRecent(dayStart), userStyle?.perDay) * volumeScale;
    const budget = level === 'full' ? Infinity : drawDay(rng, mean, userStyle?.dispersion);
    const burst = level === 'full' ? 1 : budget / Math.max(1, mean);
    let usedTotal = 0;
    // One activity budget (engine/budget.js), as engine.js: gates starts only.
    const minutes = level === 'full' ? null : dayMinutes(dailyMinutes(level, userStyle?.activity?.minutesPerDay, start, dayStart) * volumeScale, budget, mean);
    let usedMin = 0;
    let lastMin = 0; // the day's last session, the one allowed to run over
    const items = personas.flatMap((p) => planDay(p, dayStart, rng, { intensity: level === 'full' ? intensity : 1, isWeekend, hours: styleHours(userStyle) }).map((at) => ({ p, at }))).sort((a, b) => a.at - b.at);
    const left = new Map(personas.map((p) => [p.id, data.guardrails.limits.maxSearchesPerPersonaPerDay]));
    const ran = []; // sittings that ran today: { p, at, end }
    // THREADS (round 63): threads end after their life; new ones start on
    // topics no living persona or other thread holds.
    const refreshDay = () => {
  ({ threads, made: threadCount.threads } = refreshThreads(threads, {
    data, rng: threadRng, now: dayStart, userTopics, blocked, ageBand: personas[0]?.ageBand,
    avoid: personas.flatMap((p) => p.interests.map((i) => i.topicId)), first: d === 0, made: threadCount.threads,
    // Round 65 freeze v6: a thread follows a thing the person already
    // owns, so they have read a few names about it before the first visit
    // (1-3 of the topic's page names); the writer starts on one of them
    // instead of inventing a model.
    names: (t) => {
      const owned = threadRng.shuffle([...(pageNames[`topic:${t.id}`] || [])]).slice(0, threadRng.int(1, 3));
      return owned.length ? rememberNames({}, `topic:${t.id}`, owned, dayStart)[`topic:${t.id}`] || [] : [];
    },
  }));
  if (threadTasks) {
    const lead = personas[0];
    for (const th of threads) {
      if (tasked.has(th.root)) continue;
      tasked.add(th.root);
      // As engine.js askWriter: asked when the thread starts; the app has read no names about it yet.
      threadTasks.push(...threadPlanTasks([{ ...th, learned: [] }], lead ? `${lead.name}, ${lead.age}, ${lead.lifeStage}` : '', taskRng, dayStart, { single: targetStyle(userStyle).single }));
    }
  }
    };
    // One thread visit's rows (both thread paths); the names it reads go to
    // the thread. -> { block, end }
    const visitRows = (r, th, plan, t, embed) => {
      const key = `topic:${th.topicId}`;
      const session = `${install}:${r.p.id}:${r.at}:thread`;
      const block = [];
      for (const q of plan.queries) {
        const clicks = sampleSerpClicks(threadRng, clickWeights(userStyle));
        const ranks = Array.from({ length: clicks }, () => pickRank(threadRng, MODEL.rankWeights.length) + 1);
        const dwell = ranks.map(() => sampleDwellSeconds(threadRng, { speed: r.p.habits.readSpeed }));
        block.push(JSON.stringify({ source: 'persona', user: `${install}:${r.p.id}`, install, session, ts: Math.round(t / 1000), query: q, clicks: ranks, dwell, label: plan.label, persona: `${r.p.name}, ${r.p.age}, ${r.p.lifeStage}`, names: th.learned.map((x) => x.term).slice(0, 6), stage: 'thread', thread: th.root, ...(embed ? { host: r.session } : {}), ...(schedule ? { style: wording(userStyle) } : {}), ...(tierTag ? { tier: 'thread' } : {}) }));
        const { typist } = typingHabits(r.p);
        const typingMs = typingPlan(threadRng, q, typist, samplePace(threadRng)).reduce((a, k) => a + k.delay, 0) + 300 + threadRng.next() * 900;
        const serpScan = Math.max(3, Math.round(sampleDwellSeconds(threadRng, { speed: r.p.habits.readSpeed }) * 0.35));
        const perClick = dwell.reduce((a, b) => a + b + threadRng.range(1, 3) + threadRng.range(1, 2), 0);
        t += typingMs + (threadRng.range(1, 3) + serpScan + perClick) * 1000;
        const pool = pageNames[key];
        if (pool) {
          const seen = pool.filter((x) => hashString(`${install}:${x}`) % 2 === 0);
          for (let c = 0; c < ranks.length; c++) {
            const names = threadRng.shuffle(seen).slice(0, threadRng.int(1, 3));
            if (names.length) th.learned = rememberNames({ [key]: th.learned }, key, names, t)[key] || th.learned;
          }
        }
      }
      return { block, end: t };
    };
    // --thread-path app: the app's own thread path (runtime/engine.js tick).
    // A thread is due on the plan day of its `next` time; each sitting of that
    // day that starts (past the budget gate) takes it with threads.js
    // hostChance: the visit takes the sitting's place, or (THREADS.embed)
    // follows it 20-90 s after it ends. Its searches
    // and minutes count against today's budget as any sitting's do, so the
    // sittings after it thin out as in the app. A day holds one thread at most.
    let threadToday = false;
    const runVisit = (r, th, t0, embed, searchesLeft) => {
      const clone = structuredClone(r.p); // the visit leaves the persona as it was
      const key = `topic:${th.topicId}`;
      clone.learned = { ...(clone.learned || {}), [key]: th.learned };
      const plan = planSession(clone, data, threadRng, { now: r.at, blocked, searchesLeft: Math.max(1, searchesLeft), userStyle, kind: 'thread', thread: { topicId: th.topicId }, tails: false });
      if (!plan) return false;
      threadToday = true;
      threadCount.visits++;
      if (embed) threadCount.embedded++;
      const { block, end } = visitRows(r, th, plan, t0, embed);
      lines.push(...block);
      usedTotal += plan.queries.length;
      left.set(r.p.id, left.get(r.p.id) - plan.queries.length);
      usedMin += (end - t0) / 60000;
      th.next = nextVisit(r.at, threadRng);
      return end;
    };
    if (THREADS.on && appThreads) refreshDay();
    items.forEach(({ p, at }, idx) => {
      {
        if (!minutesAllowStart(usedMin, minutes)) return;
        if (level !== 'full' && !rng.chance(sessionChance(budget - usedTotal, items.length - idx, burst))) return;
        const searchesLeft = Math.min(left.get(p.id), capTotal - usedTotal); // as engine.js: the budget gates starts only
        // --thread-path app (as engine.js): a due thread takes this sitting, or follows it.
        const dueTh = THREADS.on && appThreads && !threadToday ? threads.find((th) => th.next < dayStart + DAY) : null; // due on its plan day, as engine.js
        const hostHere = !!dueTh && threadRng.next() < hostChance(items.length - idx, budget - usedTotal, burst);
        const embedTh = hostHere && THREADS.embed > 0 && threadRng.next() < THREADS.embed;
        if (embedTh) threadToday = true; // as engine.js threadDay: set when the host starts
        if (hostHere && !embedTh && runVisit({ p, at, session: null }, dueTh, at + threadRng.int(0, 20000), false, searchesLeft)) return;
        let account = null;
        if (FLATTEN.on) {
          while (ledger.length && ledger[0].at < at - 365 * DAY) ledger.shift();
          const counts = {};
          for (const x of ledger) counts[x.key] = (counts[x.key] || 0) + 1;
          account = { counts, total: ledger.length };
        }
        const plan = planSession(p, data, rng, { now: at, blocked, searchesLeft, userStyle, burst, tails: false, account });
        if (!plan) return;
        usedTotal += plan.queries.length;
        left.set(p.id, left.get(p.id) - plan.queries.length);
        p.recent = rememberSearches(p.recent, plan.searched, at);
        if (plan.focus) p.focus = plan.focus;
        p.sittings = countSitting(p.sittings, plan.learnKey); // as engine.js
        if (FLATTEN.on) ledger.push({ at, key: plan.learnKey });
        let t = at + rng.int(0, 20000);
        const session = `${install}:${p.id}:${at}`;
        for (const q of plan.queries) {
          const clicks = sampleSerpClicks(rng, clickWeights(userStyle));
          const ranks = Array.from({ length: clicks }, () => pickRank(rng, MODEL.rankWeights.length) + 1);
          const dwell = ranks.map(() => sampleDwellSeconds(rng, { speed: p.habits.readSpeed }));
          lines.push(JSON.stringify({ source: 'persona', user: `${install}:${p.id}`, install, session, ts: Math.round(t / 1000), query: q, clicks: ranks, dwell, label: plan.label, persona: `${p.name}, ${p.age}, ${p.lifeStage}`, names: (p.learned?.[plan.learnKey] || []).map((x) => x.term).slice(0, 6), ...(plan.stage === 'work' ? { stage: 'work' } : {}), ...(plan.stage === 'after' ? { stage: 'after', afterOf: plan.afterOf } : {}), ...(p.carried?.[plan.learnKey] ? { thread: lineOf[p.carried[plan.learnKey]] } : {}), ...(schedule ? { style: wording(userStyle) } : {}), ...(tierTag ? { tier: p.interests.find((i) => `topic:${i.topicId}` === plan.learnKey)?.tier || plan.stage || 'arc' } : {}) }));
          // Same steps as the runtime: type the query, scan the results page
          // (engine.js: 35% of a dwell, at least 3 s), then for each click a
          // page load, the read, and Back.
          const { typist } = typingHabits(p);
          const typingMs = typingPlan(rng, q, typist, samplePace(rng)).reduce((a, k) => a + k.delay, 0) + 300 + rng.next() * 900;
          const serpScan = Math.max(3, Math.round(sampleDwellSeconds(rng, { speed: p.habits.readSpeed }) * 0.35));
          const perClick = dwell.reduce((a, b) => a + b + rng.range(1, 3) + rng.range(1, 2), 0);
          t += typingMs + (rng.range(1, 3) + serpScan + perClick) * 1000;
          const pool = pageNames[plan.learnKey];
          if (pool) {
            const seen = pool.filter((x) => hashString(`${install}:${x}`) % 2 === 0); // this install's search results
            for (let c = 0; c < ranks.length; c++) {
              const names = rng.shuffle(seen).slice(0, rng.int(1, 3)); // a page yields up to 4 (LEARN.perPage)
              if (names.length) p.learned = rememberNames(p.learned, plan.learnKey, names, t);
            }
          }
        }
        lastMin = (t - at) / 60000;
        usedMin += lastMin;
        ran.push({ p, at, end: t, session });
        if (embedTh) {
          const after = t + threadRng.int(20000, 90000);
          const n = plan.queries.length;
          const slot = placeSlot(placeRng, n); // THREAD_PLACE: n (after the last search) unless the knob is on
          if (slot === n) runVisit({ p, at, session, end: t }, dueTh, after, true, Math.min(left.get(p.id), capTotal - usedTotal));
          else {
            // Before or inside the host: the host's searches from `slot` on wait for the visit and a pause.
            const first = lines.length - n;
            const ts = JSON.parse(lines[first + slot]).ts * 1000;
            const end = runVisit({ p, at, session, end: t }, dueTh, ts + (slot ? placeRng.int(20000, 90000) : 0), true, Math.min(left.get(p.id), capTotal - usedTotal));
            if (end) {
              const shift = Math.round((end + placeRng.int(20000, 90000) - ts) / 1000);
              for (let j = first + slot; j < first + n; j++) { const o = JSON.parse(lines[j]); o.ts += shift; lines[j] = JSON.stringify(o); }
            }
          }
        }
      }
    });
    if (THREADS.on && appThreads) {
      // A visit is written when it is planned; keep the day's rows in time order (stable).
      const day = lines.splice(dayFrom).map((l, i) => [JSON.parse(l).ts, i, l]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
      lines.push(...day.map((x) => x[2]));
    }
    if (accountsOn) {
      // One noise window: a check never overlaps a sitting (or another check).
      const gapMs = MODEL.minSessionGapMinutes * 60000;
      const busy = ran.map((r) => [r.at - gapMs, r.end + gapMs]);
      for (const r of ran) {
        if (!accRng.chance(ACCOUNTS.share / (1 - ACCOUNTS.share))) continue;
        // A time the persona would sit down anyway; up to 3 tries to miss the day's sittings.
        let at = null;
        for (let k = 0; k < 3 && at == null; k++) {
          const h = accRng.pick(planDay(r.p, dayStart, accRng, { isWeekend, hours: styleHours(userStyle) }));
          if (h != null && !busy.some(([a, b]) => h >= a && h <= b)) at = h;
        }
        if (at == null) continue;
        // ownHosts: the bench user shares no sites with personas, so checks open the site, as the app will once it passes the user's own sites.
        const plan = planSession(r.p, data, accRng, { now: at, blocked, searchesLeft: 10, userStyle, kind: 'account', ownHosts: new Set() });
        if (!plan) continue;
        accountChecks++;
        let t = at + accRng.int(0, 20000);
        const session = `${install}:${r.p.id}:${at}:accounts`;
        for (const q of plan.accountQueries) {
          // Untyped: the bench types every sitting afterwards (writer/type.mjs).
          const dwell = [sampleDwellSeconds(accRng, { speed: r.p.habits.readSpeed })]; // the site's own page, top result
          lines.push(JSON.stringify({ source: 'persona', user: `${install}:${r.p.id}`, install, session, ts: Math.round(t / 1000), query: q, clicks: [1], dwell, label: plan.label, persona: `${r.p.name}, ${r.p.age}, ${r.p.lifeStage}`, names: [], stage: 'account', ...(schedule ? { style: wording(userStyle) } : {}) }));
          const { typist } = typingHabits(r.p);
          const typingMs = typingPlan(accRng, q, typist, samplePace(accRng)).reduce((a, k) => a + k.delay, 0) + 300 + accRng.next() * 900;
          const serpScan = Math.max(3, Math.round(sampleDwellSeconds(accRng, { speed: r.p.habits.readSpeed }) * 0.35));
          t += typingMs + (accRng.range(1, 3) + serpScan + dwell[0] + accRng.range(1, 3) + accRng.range(1, 2)) * 1000;
        }
        busy.push([at - gapMs, t + gapMs]);
      }
    }
    if (AFTER.on) {
      // Round 56: after each sitting, a tail sitting with chance share/(1-share),
      // so tails are about AFTER.share x the freshest weight of all sittings.
      const gapMs = MODEL.minSessionGapMinutes * 60000;
      const busy = ran.map((r) => [r.at - gapMs, r.end + gapMs]);
      for (const r of ran) {
        const owned = ownedThreads(r.p, data, r.at);
        if (!owned.length) continue;
        const share = Math.min(0.9, AFTER.share * Math.max(...owned.map((x) => x.w)));
        if (!afterRng.chance(share / (1 - share))) continue;
        let at = null;
        for (let k = 0; k < 3 && at == null; k++) {
          const h = afterRng.pick(planDay(r.p, dayStart, afterRng, { isWeekend, hours: styleHours(userStyle) }));
          if (h != null && !busy.some(([a, b]) => h >= a && h <= b)) at = h;
        }
        if (at == null) continue;
        // A copy: a tail leaves the persona's state as it was, so the sittings after it run as before.
        const plan = planSession(structuredClone(r.p), data, afterRng, { now: at, blocked, searchesLeft: data.guardrails.limits.maxSearchesPerPersonaPerDay, userStyle, kind: 'after' });
        if (!plan) continue;
        const stage = plan.stage === 'after' ? 'after' : 'shelved';
        tailCount[stage]++;
        let t = at + afterRng.int(0, 20000);
        const session = `${install}:${r.p.id}:${at}:after`;
        const block = [];
        for (const q of plan.queries) {
          const clicks = sampleSerpClicks(afterRng, clickWeights(userStyle));
          const ranks = Array.from({ length: clicks }, () => pickRank(afterRng, MODEL.rankWeights.length) + 1);
          const dwell = ranks.map(() => sampleDwellSeconds(afterRng, { speed: r.p.habits.readSpeed }));
          block.push({ ts: Math.round(t / 1000), line: JSON.stringify({ source: 'persona', user: `${install}:${r.p.id}`, install, session, ts: Math.round(t / 1000), query: q, clicks: ranks, dwell, label: plan.label, persona: `${r.p.name}, ${r.p.age}, ${r.p.lifeStage}`, names: (r.p.learned?.[plan.learnKey] || []).map((x) => x.term).slice(0, 6), stage, afterOf: plan.afterOf, ...(schedule ? { style: wording(userStyle) } : {}) }) });
          const { typist } = typingHabits(r.p);
          const typingMs = typingPlan(afterRng, q, typist, samplePace(afterRng)).reduce((a, k) => a + k.delay, 0) + 300 + afterRng.next() * 900;
          const serpScan = Math.max(3, Math.round(sampleDwellSeconds(afterRng, { speed: r.p.habits.readSpeed }) * 0.35));
          const perClick = dwell.reduce((a, b) => a + b + afterRng.range(1, 3) + afterRng.range(1, 2), 0);
          t += typingMs + (afterRng.range(1, 3) + serpScan + perClick) * 1000;
        }
        if (!block.length) continue;
        // Slot the whole sitting in before the first of today's rows that comes later; the other rows keep their order.
        let i = dayFrom;
        while (i < lines.length && JSON.parse(lines[i]).ts <= block[0].ts) i++;
        lines.splice(i, 0, ...block.map((b) => b.line));
        busy.push([at - gapMs, t + gapMs]);
      }
    }
    if (THREADS.on && !appThreads) {
      // Round 63: threads end after their life; new ones start on topics no
      // living persona or other thread holds. Then each thread due today takes
      // the place of one of the day's sittings (none today: it waits a day).
      if (!appThreads) refreshDay();
      const taken = new Set();
      for (const th of threads) {
        if (th.next >= dayStart + DAY) continue;
        // Round 77: with the thread shape on, one thread a day at most.
        if (THREADS.embed > 0 && taken.size) { th.next = dayStart + DAY; continue; }
        const free = ran.filter((r) => !taken.has(r.session));
        if (!free.length) { th.next = dayStart + DAY; continue; }
        const r = threadRng.pick(free);
        // A copy: the visit leaves the persona's state as it was, so the sittings after it run as before.
        const clone = structuredClone(r.p);
        const key = `topic:${th.topicId}`;
        clone.learned = { ...(clone.learned || {}), [key]: th.learned };
        const plan = planSession(clone, data, threadRng, { now: r.at, blocked, searchesLeft: data.guardrails.limits.maxSearchesPerPersonaPerDay, userStyle, kind: 'thread', thread: { topicId: th.topicId }, tails: false });
        if (!plan) { th.next = dayStart + DAY; continue; }
        taken.add(r.session);
        threadCount.visits++;
        // Round 77 (THREADS.embed): this share of visits follows its host sitting, which stays.
        const embed = THREADS.embed > 0 && threadRng.next() < THREADS.embed;
        let t = r.at + threadRng.int(0, 20000);
        if (embed) {
          // After the host sitting ends (its last results read), as the app
          // runs it: runtime/engine.js threadAfter. Round 77 itself timed it
          // from the host's last search instead (see docs/why.md 40).
          t = (THREADS.embedFrom === 'search' ? Math.max(...lines.slice(dayFrom).filter((l) => l.includes(`"session":"${r.session}"`)).map((l) => JSON.parse(l).ts)) * 1000 : r.end) + threadRng.int(20000, 90000);
          threadCount.embedded++;
        }
        // THREAD_PLACE (knob): the visit may go before or inside its host instead of after it.
        let hostAt = null;
        let held = null;
        if (embed && THREAD_PLACE.any) {
          const hostRows = [];
          for (let j = dayFrom; j < lines.length; j++) if (lines[j].includes(`"session":"${r.session}"`)) hostRows.push(j);
          const slot = placeSlot(placeRng, hostRows.length);
          if (slot < hostRows.length) {
            hostAt = JSON.parse(lines[hostRows[slot]]).ts * 1000;
            t = hostAt + (slot ? placeRng.int(20000, 90000) : 0);
            held = hostRows.slice(slot).map((j) => lines[j]);
            for (const j of hostRows.slice(slot).reverse()) lines.splice(j, 1);
          }
        }
        const { block, end } = visitRows(r, th, plan, t, embed);
        // Mark the replaced sitting's rows (not a host's); slot the visit in where it sat.
        let i = dayFrom;
        for (let j = dayFrom; j < lines.length && !embed; j++) {
          if (lines[j].includes(`"session":"${r.session}"`)) lines[j] = lines[j].replace(/}$/, ',"replaced":true}');
        }
        const ts0 = JSON.parse(block[0]).ts;
        while (i < lines.length && JSON.parse(lines[i]).ts <= ts0) i++;
        lines.splice(i, 0, ...block);
        if (held) {
          // The host's searches from there on come after the visit and a pause, in their order.
          const shift = Math.round((end + placeRng.int(20000, 90000) - hostAt) / 1000);
          const moved = held.map((l) => { const o = JSON.parse(l); o.ts += shift; return JSON.stringify(o); });
          let k = i + block.length;
          while (k < lines.length && JSON.parse(lines[k]).ts <= JSON.parse(moved[0]).ts) k++;
          lines.splice(k, 0, ...moved);
        }
        th.next = nextVisit(r.at, threadRng);
      }
    }
    dayStats.push({ minutes, usedMin, lastMin });
  }
}
writeFileSync(out, lines.join('\n') + '\n');
if (threadTasks) writeFileSync(args['thread-tasks'], threadTasks.map((t) => JSON.stringify(t)).join('\n') + (threadTasks.length ? '\n' : ''));
// Persona time against the activity budget: the gate stops new sessions, so a
// day can only run over by the session that was already going.
const withBudget = dayStats.filter((d) => d.minutes != null);
const over = withBudget.map((d) => d.usedMin - d.minutes).filter((x) => x > 0);
const meanMin = dayStats.reduce((a, d) => a + d.usedMin, 0) / Math.max(1, dayStats.length);
console.log(`persona minutes per day: mean ${meanMin.toFixed(1)}, max ${Math.max(0, ...dayStats.map((d) => d.usedMin)).toFixed(1)}; budgeted days ${withBudget.length}, over budget ${over.length} (most ${Math.max(0, ...over).toFixed(1)} min)`);
if (args['stats-out']) writeFileSync(args['stats-out'], JSON.stringify(dayStats));
console.log(`wrote ${lines.length} persona queries from ${installs} installs over ${days} days to ${out}${accountsOn ? ` (${accountChecks} account checks)` : ''}${LASTING.on ? ` (${carriedCount} interests handed on)` : ''}${AFTER.on ? ` (tail sittings: ${tailCount.after} owned, ${tailCount.shelved} shelved)` : ''}${THREADS.on ? ` (${threadCount.threads} threads, ${threadCount.visits} visits in place of sittings${THREADS.embed > 0 ? `, ${threadCount.embedded} of them after a host sitting instead` : ''})` : ''}`);
