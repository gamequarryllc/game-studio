// "How far from you": persona interests as a tree growing out from the user.
// Pure layout (no DOM) so it can be tested; dashboard.js draws it as SVG.
// Rings: your own topics (never given to personas) around the centre, then
// near, medium and far interests; interests a persona picked up later hang
// off the interest they grew from, one ring further out.
// SPDX-License-Identifier: GPL-3.0-or-later

import { interestRamp } from '../engine/personas.js';

export const RINGS = { own: 70, near: 150, medium: 230, far: 310, max: 330 };
const order = { near: 1, medium: 2, far: 3 };

export function treeLayout({ personas, topics, userTopics = [], now = Date.now(), size = 760 }) {
  const c = size / 2;
  const at = (r, a) => ({ x: c + r * Math.cos(a), y: c + r * Math.sin(a) });
  const label = (id) => topics.find((t) => t.id === id)?.label || id;
  const areas = (id) => topics.find((t) => t.id === id)?.areas || [];
  const nodes = [{ id: 'you', label: 'You', kind: 'you', ...at(0, 0), r: 22 }];
  const edges = [];
  userTopics.forEach((id, i) => {
    const a = (i / Math.max(1, userTopics.length)) * 2 * Math.PI - Math.PI / 2;
    nodes.push({ id: `own:${id}`, label: label(id), kind: 'own', ...at(RINGS.own, a), r: 6, angle: a });
    edges.push({ from: 'you', to: `own:${id}`, kind: 'own' });
  });
  const n = personas.length || 1;
  personas.forEach((p, pi) => {
    const a0 = (pi / n) * 2 * Math.PI - Math.PI / 2;
    const span = (2 * Math.PI) / n;
    const list = [...p.interests].sort((x, y) => (order[x.tier] || 4) - (order[y.tier] || 4) || (x.startAt || 0) - (y.startAt || 0));
    const placed = new Map();
    list.forEach((it, k) => {
      const parent = it.from && placed.get(it.from);
      // Alternate a little in and out so neighbours' labels don't collide.
      const ring = parent ? Math.min(RINGS.max, parent.ring + 80) : Math.min(RINGS.max, (RINGS[it.tier] || RINGS.medium) + (k % 3 - 1) * 22);
      const a = parent ? parent.angle + ((k % 2 ? 1 : -1) * span) / 10 : a0 + span * ((k + 0.5) / list.length) * 0.9 + span * 0.05;
      const ramp = interestRamp(it, now);
      const node = { id: `${p.id}:${it.topicId}`, label: label(it.topicId), kind: 'interest', persona: pi, personaName: p.name, tier: it.tier || 'medium', ramp, started: ramp > 0, startsIn: it.startAt && it.startAt > now ? Math.ceil((it.startAt - now) / 864e5) : 0, ...at(ring, a), r: 5 + 7 * ramp, ring, angle: a };
      nodes.push(node);
      placed.set(it.topicId, node);
      // Link to what it grew from: the interest it branched off, else your
      // own topic it sits next to, else you.
      const own = userTopics.find((u) => areas(u).some((x) => areas(it.topicId).includes(x)));
      edges.push({ from: parent ? parent.id : own ? `own:${own}` : 'you', to: node.id, kind: parent ? 'grown' : 'start', persona: pi });
    });
  });
  return { nodes, edges, size };
}
