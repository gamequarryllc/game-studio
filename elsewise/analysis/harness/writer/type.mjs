// Types written sessions the way the extension does before judging them:
// the planner's written path (kept typos at the persona's and user's rate,
// most retyped right after). Without this the bench judged searches no
// installed copy would ever type.
//
//   node type.mjs filled.jsonl style.json out.jsonl [--pages page_names.json] [--seed S] [--no-typos]
//
// filled.jsonl comes from skeleton.py fill; style.json is the user style
// (userStyle.js fields; fix is the share of searches retyped after a typo).
// --pages also plays the pages read during each session: after every search
// the persona reads one or two pages naming things from the fixture for its
// interest, and the next search can switch to one of them, as the extension
// does (learn.js borrowFromPage). The fixture stands in for real pages.
import { readFileSync, writeFileSync } from 'node:fs';
import { loadData } from '../../../tests/helpers.mjs';
import { generatePersona } from '../../../extension/engine/personas.js';
import { planSession } from '../../../extension/engine/planner.js';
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
  if (!sessions.has(r.session)) sessions.set(r.session, []);
  sessions.get(r.session).push(r);
}
let typos = 0;
let total = 0;
let borrowed = 0;
const topicId = (label) => data.topics.find((t) => t.label === label)?.id;
const pageNamesFor = (label) => (pages && (pages[`topic:${topicId(label)}`] || pages[`label:${label}`])) || [];
const history = new Map(); // persona -> searches so far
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
    for (const r of list) seenBy.add(r.query.toLowerCase());
    history.set(list[0].user, seenBy);
  }
  if (noTypos) continue;
  const now = list[0].ts * 1000;
  const persona = generatePersona(data, { now: now - 40 * 86400000, seed: hash(list[0].user), blocked });
  const queries = list.map((r) => r.query);
  const plan = planSession(persona, data, makeRng(hash(typeSeed + sid)), { now, blocked, searchesLeft: 50, userStyle: style, writtenFor: () => ({ queries, at: now }) });
  if (!plan?.written || plan.queries.length !== queries.length) continue;
  plan.queries.forEach((q, i) => {
    total++;
    if (!queries.includes(q)) typos++; // a retry spelled right is not a typo
    list[i].query = q;
  });
}
writeFileSync(outFile, rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
console.log(`typed ${sessions.size} sessions, ${total} searches, ${typos} typed with a typo${pages ? `, ${borrowed} switched to a name read on a page` : ''}`);
