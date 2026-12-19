// Loads the persona and rule data files that ship with the extension.
// SPDX-License-Identifier: GPL-3.0-or-later

import { api } from './api.js';
import { makeData } from '../engine/personas.js';

let cache = null;

async function json(name) {
  const res = await fetch(api.runtime.getURL(`data/${name}`));
  return res.json();
}

export async function loadData() {
  if (cache) return cache;
  const [population, topics, arcs, slots, guardrails, engines, readers, categories, work, everyday, accounts] = await Promise.all(
    ['population', 'topics', 'arcs', 'slots', 'guardrails', 'engines', 'readers', 'categories', 'work', 'everyday', 'accounts'].map((n) => json(`${n}.json`)),
  );
  cache = {
    ...makeData({ population, topics, arcs, slots, guardrails, engines, work, everyday, accounts }),
    engineSkips: engines.resultHostsToSkip,
    readers,
    categories: categories.categories,
  };
  return cache;
}
