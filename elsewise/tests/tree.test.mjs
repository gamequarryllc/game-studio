import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generatePersona, evolvePersona } from '../extension/engine/personas.js';
import { makeRng } from '../extension/engine/rng.js';
import { treeLayout, RINGS } from '../extension/ui/tree.js';
import { loadData } from './helpers.mjs';

const data = loadData();
const now = Date.UTC(2026, 11, 5);

test('interest tree: near inside, far outside, grown interests hang off their parent', () => {
  const ps = [1, 2, 3].map((s) => generatePersona(data, { now, seed: s, userTopics: ['home-diy'] }));
  let t = now;
  const rng = makeRng(1);
  for (let d = 0; d < 120; d++) { t += 864e5; for (const p of ps) evolvePersona(p, data, { now: t, rng, userTopics: ['home-diy'] }); }
  const { nodes, edges } = treeLayout({ personas: ps, topics: data.topics, userTopics: ['home-diy'], now: t });
  const dist = (n) => Math.hypot(n.x - 380, n.y - 380);
  const near = nodes.filter((n) => n.tier === 'near'), far = nodes.filter((n) => n.tier === 'far');
  if (near.length && far.length) assert.ok(Math.max(...near.map(dist)) < Math.min(...far.map(dist)));
  for (const e of edges) assert.ok(nodes.some((n) => n.id === e.from) && nodes.some((n) => n.id === e.to), `${e.from} -> ${e.to}`);
  for (const n of nodes) assert.ok(dist(n) <= RINGS.max + 1);
  assert.ok(edges.some((e) => e.kind === 'grown'), 'some interests grew from others');
});
