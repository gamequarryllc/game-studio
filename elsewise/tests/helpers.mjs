import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { makeData } from '../extension/engine/personas.js';

const here = dirname(fileURLToPath(import.meta.url));
export const dataDir = join(here, '..', 'extension', 'data');
export const readJson = (name) => JSON.parse(readFileSync(join(dataDir, name), 'utf8'));

export function loadData() {
  return makeData({
    population: readJson('population.json'),
    topics: readJson('topics.json'),
    arcs: readJson('arcs.json'),
    slots: readJson('slots.json'),
    guardrails: readJson('guardrails.json'),
    engines: readJson('engines.json'),
    work: readJson('work.json'),
    everyday: readJson('everyday.json'),
    accounts: readJson('accounts.json'),
  });
}
