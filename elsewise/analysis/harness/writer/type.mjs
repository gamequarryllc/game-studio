// Types written sessions the way the extension does before judging them:
// the planner's written path (kept typos at the persona's and user's rate,
// most retyped right after). Without this the bench judged searches no
// installed copy would ever type.
//
//   node type.mjs filled.jsonl style.json out.jsonl [--pages page_names.json] [--seed S] [--no-typos] [--no-refind] [--refind] [--no-rounds]
//
// filled.jsonl comes from skeleton.py fill; style.json is the user style
// (userStyle.js fields; fix is the share of searches retyped after a typo).
// --pages also plays the pages read during each session: after every search
// the persona reads one or two pages naming things from the fixture for its
// interest, and the next search can switch to one of them, as the extension
// does (learn.js borrowFromPage). The fixture stands in for real pages.
import { readFileSync, writeFileSync } from 'node:fs';
import { loadData } from '../../../tests/helpers.mjs';
import { generatePersona, WORK, ACCOUNTS } from '../../../extension/engine/personas.js';
import { planSession, REFIND, FRAGMENTS, PACE, searchGapsFor } from '../../../extension/engine/planner.js';
import { LEARN, borrowFromPage, caseLike } from '../../../extension/engine/learn.js';
import { makeRng } from '../../../extension/engine/rng.js';
import { blockedTermList } from '../../../extension/engine/text.js';

const args = process.argv.slice(2);
const pagesAt = args.indexOf('--pages');
const pages = pagesAt >= 0 ? JSON.parse(readFileSync(args.splice(pagesAt, 2)[1], 'utf8')) : null;
const seedAt = args.indexOf('--seed'); // varies only the typing draws, for repeat runs
const typeSeed = seedAt >= 0 ? args.splice(seedAt, 2)[1] : '';
const noTyposAt = args.indexOf('--no-typos'); // control: page names only, no typing
const noTypos = noTyposAt >= 0 && args.splice(noTyposAt, 1).length > 0;
const noRefindAt = args.indexOf('--no-refind'); // control: no re-finding (before round 20)
// --refind: changes nothing since round 46 (re-finds on in the app again, planner.js REFIND.on); --no-refind is the control.
if (args.includes('--refind')) REFIND.on = true;
// Half-typed site names at the user's own share (planner.js FRAGMENTS, on
// since round 31). --no-fragments: control (before round 31). --fragments is
// kept for round 31's scripts and changes nothing.
const fragAt = args.indexOf('--fragments');
if (fragAt >= 0) args.splice(fragAt, 1);
const noFragAt = args.indexOf('--no-fragments');
// --clicks own: research knob (behavior.js CLICKS); a retyped typo opens nothing, its retry opens the row's results.
const retryClicks = args.includes('--clicks') && args[args.indexOf('--clicks') + 1] === 'own';
if (noFragAt >= 0) {
  FRAGMENTS.on = false;
  args.splice(noFragAt, 1);
}
// --fragments-from everyday: research only (round 41, planner.js FRAGMENTS.from).
const fromAt = args.indexOf('--fragments-from');
if (fromAt >= 0) FRAGMENTS.from = args.splice(fromAt, 2)[1];
// --pace: research only (round 32). Searches in a sitting are spaced like the
// user's own (planner.js PACE, style.gaps); fragments and typo retries keep
// their short offsets.
const paceAt = args.indexOf('--pace');
if (paceAt >= 0) {
  PACE.on = true;
  args.splice(paceAt, 1);
}
// The simulator already decided which sittings are about the persona's job
// (personas.js WORK, on since round 40); typing only replays them. With the
// knob on here the planner would spend extra draws on a work check whose
// answer the replay ignores, so every typo and fragment would move.
WORK.on = false;
// Same for account checks (personas.js ACCOUNTS, round 44): the simulator
// already placed them (stage 'account'); here they are only typed.
ACCOUNTS.on = false;
const noRefind = noRefindAt >= 0 && args.splice(noRefindAt, 1).length > 0;
const noRoundsAt = args.indexOf('--no-rounds'); // control: re-finds always one search (round 20a)
const noRounds = noRoundsAt >= 0 && args.splice(noRoundsAt, 1).length > 0;
const [inFile, styleFile, outFile] = args;
if (!outFile) {
  console.error('usage: node type.mjs filled.jsonl style.json out.jsonl');
  process.exit(2);
}
const hash = (s) => [...String(s)].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0, 7);
const data = loadData();
const blocked = blockedTermList(data.guardrails);
const style = JSON.parse(readFileSync(styleFile, 'utf8'));
const rows = readFileSync(inFile, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
const sessions = new Map();
for (const r of rows) {
  if (r.source !== 'persona') continue;
  // Round 77: a thread visit that follows its host sitting (skeleton.py fill
  // sets session to the host's, keeping its own as visit) is typed on its own,
  // as the extension types a thread visit (engine.js threadVisit).
  const sid = r.visit || r.session;
  if (!sessions.has(sid)) sessions.set(sid, []);
  sessions.get(sid).push(r);
}
let typos = 0;
let total = 0;
let borrowed = 0;
const topicId = (label) => data.topics.find((t) => t.label === label)?.id;
const jobId = (label) => data.jobs.find((j) => j.label === label)?.id;
const pageNamesFor = (label) => (pages && (pages[`topic:${topicId(label)}`] || pages[`label:${label}`] || pages[`work:${jobId(label)}`])) || [];
const history = new Map(); // persona -> searches so far
// Re-finding (planner.js pickRefind): persona|label -> { search: last time in ms },
// spelled right, as the extension keeps it (written.js refindHistory).
const byLabel = new Map();
const dropped = new Set(); // rows of a session that became one re-find
let refinds = 0;
let fragments = 0;
const retries = new Set(); // a typo's quick retry rows
let paced = 0;
const remember = (key, qs, at) => {
  const m = byLabel.get(key) || new Map();
  for (const q of qs) {
    m.delete(q.toLowerCase());
    m.set(q.toLowerCase(), at);
  }
  while (m.size > 12) m.delete(m.keys().next().value); // WRITTEN.history
  byLabel.set(key, m);
};
for (const [sid, list] of [...sessions].sort((a, b) => a[1][0].ts - b[1][0].ts)) {
  if (pages) {
    const rng = makeRng(hash(`pages${sid}`));
    const pool = pageNamesFor(list[0].label);
    const seenBy = history.get(list[0].user) || new Set();
    const read = [];
    for (let i = 1; i < list.length && pool.length; i++) {
      for (let k = rng.int(1, 2); k > 0; k--) read.push(...rng.shuffle(pool.slice()).slice(0, LEARN.perPage));
      const searched = new Set([...seenBy, ...list.slice(0, i).map((r) => r.query.toLowerCase())]);
      const name = borrowFromPage(rng, read, searched);
      if (name) {
        list[i].query = caseLike(name, list[i].query);
        borrowed++;
      }
    }
    // An account check (round 44) reads no pages; kept out of what the
    // persona has searched, every other session types as it did without it.
    if (list[0].stage !== 'account') for (const r of list) seenBy.add(r.query.toLowerCase());
    history.set(list[0].user, seenBy);
  }
  const now = list[0].ts * 1000;
  const key = `${list[0].user}|${list[0].label}`;
  const persona = generatePersona(data, { now: now - 40 * 86400000, seed: hash(list[0].user), blocked });
  const queries = list.map((r) => r.query);
  const refindFrom = noRefind ? null : () => [...(byLabel.get(key) || new Map())];
  const user = `${list[0].user}|`;
  const refindAll = noRefind || noRounds ? null : () => [...byLabel].filter(([k]) => k.startsWith(user)).flatMap(([k, m]) => [...m].map(([q, at]) => [q, at, k]));
  // fragmentFrom: the bench has no visited sites, so one-word names read on
  // pages and the persona's earlier one-word searches on the interest stand
  // in for them (the extension cuts from learned names and visited sites).
  const plan = planSession(persona, data, makeRng(hash(typeSeed + sid)), { now, blocked, searchesLeft: 50, userStyle: list[0].style ? { ...style, ...list[0].style } : style, writtenFor: () => ({ queries, at: now }), refindFrom, refindAll, fragmentFrom: () => [...pageNamesFor(list[0].label), ...(list[0].names || []), ...(byLabel.get(key) || new Map()).keys()].filter((x) => /^[A-Za-z][A-Za-z0-9]+$/.test(x)) });
  if (plan?.refind) {
    // The session is one earlier search looked up again (and its retry, if
    // typed wrong); the written searches stay queued in the extension, here
    // they go.
    refinds++;
    const qs = noTypos ? plan.queries.slice(0, 1) : plan.queries;
    qs.forEach((q, i) => {
      if (!list[i]) {
        // A retry comes seconds later; the next place on a round after a look at the last one.
        const gap = qs[i].toLowerCase().startsWith(qs[i - 1].toLowerCase().slice(0, 3)) ? 6 : makeRng(hash(`gap${sid}${i}`)).int(25, 200);
        const extra = { ...list[0], ts: list[i - 1].ts + gap, clicks: [], dwell: [] };
        rows.splice(rows.indexOf(list[i - 1]) + 1, 0, extra);
        list.push(extra);
      }
      list[i].query = q;
      list[i].refind = true;
    });
    for (const r of list.slice(qs.length)) dropped.add(r);
    remember(key, plan.clean.slice(0, 1), now);
    // The rest of a round belongs to the persona's other interests.
    for (const q of plan.clean.slice(1)) for (const [k, m] of byLabel) if (k.startsWith(user) && m.has(q)) remember(k, [q], now);
    continue;
  }
  remember(key, queries, now);
  if (plan?.fragment) {
    // The half-typed site name goes in as its own search shortly before the session.
    const extra = { ...list[0], ts: list[0].ts - makeRng(hash(`frag${sid}`)).int(20, 90), query: plan.fragment, clicks: [], dwell: [], fragment: true };
    rows.splice(rows.indexOf(list[0]), 0, extra);
    plan.queries = plan.queries.slice(1);
    fragments++;
  }
  if (noTypos) continue;
  if (!plan?.written || plan.queries.length < queries.length) continue;
  // Typed searches map onto the session's rows in order; a typo's retry
  // (round 21) is an extra row a few seconds after the typo.
  let k = 0; // next row
  let last = null; // the row typed last
  for (let i = 0; i < plan.queries.length; i++) {
    const q = plan.queries[i];
    total++;
    if (!queries.includes(q)) typos++; // a retry spelled right is not a typo
    const retry = i > 0 && last && !queries.includes(plan.queries[i - 1]) && q === queries[k - 1];
    if (retry || k >= list.length) {
      const extra = { ...last, ts: last.ts + makeRng(hash(`retry${sid}${i}`)).int(5, 20), clicks: [], dwell: [] };
      // --clicks own (behavior.js retypedTypo): the typo opens nothing and its
      // retry opens what the row drew, as the app does.
      if (retryClicks && retry) { Object.assign(extra, { clicks: last.clicks, dwell: last.dwell }); Object.assign(last, { clicks: [], dwell: [] }); }
      rows.splice(rows.indexOf(last) + 1, 0, extra);
      retries.add(extra);
      extra.query = q;
      last = extra;
      continue;
    }
    list[k].query = q;
    last = list[k];
    k++;
  }
}
if (PACE.on) {
  const bySession = new Map();
  for (const r of rows) if (r.source === 'persona' && !dropped.has(r)) (bySession.get(r.visit || r.session) || bySession.set(r.visit || r.session, []).get(r.visit || r.session)).push(r);
  for (const [sid, all] of bySession) {
    all.sort((a, b) => a.ts - b.ts);
    const main = all.filter((r) => !retries.has(r) && !r.fragment);
    const gaps = searchGapsFor(makeRng(hash(`pace${typeSeed}${sid}`)), all[0].style?.gaps || style.gaps, main.length);
    if (!gaps) continue;
    paced++;
    const old = new Map(all.map((r) => [r, r.ts]));
    for (let i = 1; i < main.length; i++) main[i].ts = main[i - 1].ts + gaps[i - 1];
    let lead = null; // the main row a retry follows
    for (const r of all) {
      if (!retries.has(r) && !r.fragment) lead = r;
      else if (retries.has(r) && lead) r.ts = lead.ts + (old.get(r) - old.get(lead));
    }
  }
}
writeFileSync(outFile, rows.filter((r) => !dropped.has(r)).map((r) => JSON.stringify(r)).join('\n') + '\n');
console.log(`typed ${sessions.size} sessions, ${total} searches, ${typos} typed with a typo${pages ? `, ${borrowed} switched to a name read on a page` : ''}, ${refinds} sessions re-found an earlier search, ${fragments} opened with a half-typed site name${PACE.on ? `, ${paced} sessions spaced like the user` : ''}`);
