// Types written sessions the way the extension does before judging them:
// the planner's written path (kept typos at the persona's and user's rate,
// most retyped right after). Without this the bench judged searches no
// installed copy would ever type.
//
//   node type.mjs filled.jsonl style.json out.jsonl
//
// filled.jsonl comes from skeleton.py fill; style.json is the user style
// (userStyle.js fields; fix is the share of searches retyped after a typo).
import { readFileSync, writeFileSync } from 'node:fs';
import { loadData } from '../../../tests/helpers.mjs';
import { generatePersona } from '../../../extension/engine/personas.js';
import { planSession } from '../../../extension/engine/planner.js';
import { makeRng } from '../../../extension/engine/rng.js';
import { blockedTermList } from '../../../extension/engine/text.js';

const [inFile, styleFile, outFile] = process.argv.slice(2);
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
for (const [sid, list] of sessions) {
  const now = list[0].ts * 1000;
  const persona = generatePersona(data, { now: now - 40 * 86400000, seed: hash(list[0].user), blocked });
  const queries = list.map((r) => r.query);
  const plan = planSession(persona, data, makeRng(hash(sid)), { now, blocked, searchesLeft: 50, userStyle: style, writtenFor: () => ({ queries, at: now }) });
  if (!plan?.written || plan.queries.length !== queries.length) continue;
  plan.queries.forEach((q, i) => {
    total++;
    if (q !== list[i].query) typos++;
    list[i].query = q;
  });
}
writeFileSync(outFile, rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
console.log(`typed ${sessions.size} sessions, ${total} searches, ${typos} changed by typos`);
