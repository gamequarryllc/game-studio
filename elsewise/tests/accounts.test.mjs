import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadData, readJson } from './helpers.mjs';
import { generatePersona, accountsFor, leaveAccounts, takeAccounts, ACCOUNTS, accountHosts, accountHostOf, ownAccountHosts, noteAccountVisit, ACCOUNT_SLACK_MS } from '../extension/engine/personas.js';
import { planSession, accountQueries } from '../extension/engine/planner.js';
import { makeRng } from '../extension/engine/rng.js';
import { blockedTermList } from '../extension/engine/text.js';

const data = loadData();
const blocked = blockedTermList(data.guardrails);
const now = Date.UTC(2026, 2, 2, 23);
const personas = Array.from({ length: 60 }, (_, i) => generatePersona(data, { now, seed: 500 + i, blocked }));

test('accounts data: every provider has a site and searches, shares are shares', () => {
  const file = readJson('accounts.json');
  for (const c of file.categories) {
    assert.ok(['one', 'each'].includes(c.pick), c.id);
    assert.ok(c.check > 0 && c.source, c.id);
    for (const x of c.providers) {
      assert.ok(x.host && x.queries.length, x.id);
      for (const q of x.queries) assert.equal(q, q.toLowerCase(), `${x.id}: ${q}`);
      if (c.pick === 'each') assert.ok(x.own > 0 && x.own < 1, x.id);
      else assert.ok(x.weight > 0, x.id);
    }
  }
});

test('a persona keeps the same accounts, a pay site only with a job, one bank at most', () => {
  for (const p of personas) {
    const a = accountsFor(p, data);
    assert.deepEqual(a, accountsFor(p, data));
    if (p.rhythm.workStart == null) assert.ok(!a.some((x) => x.category === 'payroll'));
    assert.ok(a.filter((x) => x.category === 'bank').length <= 1);
    assert.ok(a.filter((x) => x.category === 'card').length <= 2);
  }
  const banked = personas.filter((p) => accountsFor(p, data).some((x) => x.category === 'bank')).length;
  assert.ok(banked >= 50, `banked ${banked} of 60`);
  // A category's checking is shared among its accounts.
  const p = personas.find((x) => accountsFor(x, data).filter((a) => a.category === 'streaming').length >= 2);
  const s = accountsFor(p, data).filter((a) => a.category === 'streaming');
  assert.ok(Math.abs(s.reduce((t, a) => t + a.check, 0) - 1) < 1e-9);
});

test("the user's own sites are never a persona's account", () => {
  for (const p of personas) {
    const all = accountsFor(p, data);
    const bank = all.find((x) => x.category === 'bank');
    if (!bank) continue;
    const mine = new Set([bank.host]);
    const other = accountsFor(p, data, mine);
    assert.ok(!other.some((x) => x.host === bank.host));
    assert.ok(other.some((x) => x.category === 'bank'), 'still has a bank, another one');
  }
});

test('a retiring persona hands its accounts to the next one', () => {
  const [a, b] = personas;
  const freed = [];
  leaveAccounts(a, freed);
  takeAccounts(b, freed);
  assert.deepEqual(accountsFor(b, data).map((x) => x.id), accountsFor(a, data).map((x) => x.id));
});

test('an account check: habitual searches, no repeats, no pages without the user sites, no learning', () => {
  const p = personas.find((x) => accountsFor(x, data).length >= 4);
  const counts = {};
  for (let s = 0; s < 300; s++) {
    const plan = planSession(p, data, makeRng(s), { now, blocked, searchesLeft: 10, kind: 'account' });
    assert.equal(plan.kind, 'account');
    assert.equal(plan.learnKey, null);
    assert.equal(plan.maxPages, 0);
    assert.equal(new Set(plan.accountQueries).size, plan.accountQueries.length);
    assert.ok(plan.accountQueries.length >= 1 && plan.accountQueries.length <= 4);
    for (const q of plan.accountQueries) counts[q] = (counts[q] || 0) + 1;
  }
  // Accounts mostly get their one habitual search (ACCOUNTS.habit 0.8, plus
  // the habit's share of the other draws: about 0.87). Pooled over accounts,
  // so one account's few dozen checks can't fail it by chance.
  const acc = accountsFor(p, data).filter((a) => a.queries.length > 1);
  const seen = acc.map((a) => a.queries.map((q) => counts[q] || 0));
  const top = seen.reduce((x, s) => x + Math.max(...s), 0);
  const total = seen.reduce((x, s) => x + s.reduce((a, b) => a + b, 0), 0);
  assert.ok(total >= 100 && top / total > 0.75, `${top}/${total}`);
  const withSites = planSession(p, data, makeRng(1), { now, blocked, searchesLeft: 10, kind: 'account', ownHosts: new Set() });
  assert.equal(withSites.maxPages, withSites.accountQueries.length);
  // Each search it planned leads to its site; typos and half-typed starts lead nowhere.
  const hosts = new Set(accountsFor(p, data).map((a) => a.host));
  for (const q of withSites.accountQueries) assert.ok(hosts.has(withSites.accountSites[q.toLowerCase()]), q);
  assert.equal(Object.keys(withSites.accountSites).length, withSites.accountQueries.length);
  assert.equal(planSession(p, data, makeRng(1), { now, blocked, searchesLeft: 10, kind: 'account' }).accountSites, undefined, 'no click-through without the user sites');
});

test('the user own provider sites: told apart from the noise tab visits, never picked', () => {
  const all = accountHosts(data);
  assert.ok(all.includes('chase.com') && all.length > 50);
  assert.equal(accountHostOf('https://secure.chase.com/web/auth', all), 'chase.com');
  assert.equal(accountHostOf('https://notchase.com/', all), null);
  assert.equal(accountHostOf('not a url', all), null);
  const t = now - 5 * 864e5;
  // A persona's own load (within the slack) is not yours; a visit an hour later is.
  const noted = noteAccountVisit(undefined, 'chase.com', t);
  assert.deepEqual([...ownAccountHosts({ 'chase.com': [t + 20000] }, noted)], []);
  assert.deepEqual([...ownAccountHosts({ 'chase.com': [t + 20000, t + 3600e3] }, noted)], ['chase.com']);
  assert.deepEqual([...ownAccountHosts({ 'wellsfargo.com': [t] }, noted)], ['wellsfargo.com']);
  assert.ok(ACCOUNT_SLACK_MS >= 60e3 && ACCOUNT_SLACK_MS <= 10 * 60e3);
  // Notes keep 100 days and at most 300 a site.
  let n = noteAccountVisit(undefined, 'chase.com', t - 120 * 864e5);
  n = noteAccountVisit(n, 'chase.com', t);
  assert.deepEqual(n['chase.com'], [t]);
  for (let i = 0; i < 400; i++) n = noteAccountVisit(n, 'chase.com', t + i);
  assert.equal(n['chase.com'].length, 300);
  // A persona whose bank is yours gets another one in its place.
  const p = personas.find((x) => accountsFor(x, data).some((a) => a.category === 'bank'));
  const bank = accountsFor(p, data).find((a) => a.category === 'bank');
  const swapped = accountsFor(p, data, new Set([bank.host]));
  assert.ok(!swapped.some((a) => a.host === bank.host));
});

test('accounts off: no account checks; on at share 1, every sitting is one', () => {
  assert.equal(ACCOUNTS.on, false);
  const p = personas[3];
  for (let s = 0; s < 50; s++) assert.notEqual(planSession(p, data, makeRng(s), { now, blocked, searchesLeft: 10 })?.kind, 'account');
  ACCOUNTS.on = true;
  const share = ACCOUNTS.share;
  ACCOUNTS.share = 1;
  try {
    assert.equal(planSession(p, data, makeRng(1), { now, blocked, searchesLeft: 10 }).kind, 'account');
  } finally {
    ACCOUNTS.on = false;
    ACCOUNTS.share = share;
  }
  const rng = makeRng(9);
  const q = accountQueries(rng, accountsFor(p, data), p.id);
  assert.ok(q.length >= 1);
});

test('bench: account checks take no session number and pass through fill unwritten', () => {
  const dir = mkdtempSync(join(tmpdir(), 'acc-'));
  const rows = [
    { source: 'persona', session: 'a', ts: 1, query: 'x', label: 'L', names: [] },
    { source: 'persona', session: 'acc', ts: 2, query: 'chase login', label: ACCOUNTS.label, names: [], stage: 'account' },
    { source: 'persona', session: 'b', ts: 3, query: 'y', label: 'L', names: [] },
  ];
  writeFileSync(join(dir, 'sim.jsonl'), rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
  const py = join(dirname(fileURLToPath(import.meta.url)), '..', 'analysis', 'harness', 'writer', 'skeleton.py');
  execFileSync('python3', [py, 'make', join(dir, 'sim.jsonl'), join(dir, 'sk.jsonl')]);
  const sk = readFileSync(join(dir, 'sk.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.deepEqual(sk.map((x) => x.id), [1, 2]);
  writeFileSync(join(dir, 'w.jsonl'), [{ id: 1, queries: ['one'] }, { id: 2, queries: ['two'] }].map((x) => JSON.stringify(x)).join('\n') + '\n');
  execFileSync('python3', [py, 'fill', join(dir, 'sim.jsonl'), join(dir, 'w.jsonl'), join(dir, 'f.jsonl')]);
  const f = readFileSync(join(dir, 'f.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.deepEqual(f.map((r) => r.query), ['one', 'chase login', 'two']);
});

test('pre-ship: no home internet; a regional provider only where the persona lives', () => {
  const file = readJson('accounts.json');
  assert.ok(!file.categories.some((c) => c.id === 'internet'));
  const regional = file.categories.flatMap((c) => c.providers).filter((x) => x.metros);
  assert.ok(regional.length > 0);
  for (const p of personas) for (const a of accountsFor(p, data)) assert.ok(!a.metros || a.metros.includes(p.city), `${a.id} for ${p.city}`);
  // With a footprint, the provider is picked only by personas in it.
  const one = { id: 'bank', own: 1, pick: 'one', check: 1, providers: [{ id: 'local', weight: 1, host: 'local.test', queries: ['local bank'], metros: ['Denver'] }, { id: 'big', weight: 1e-9, host: 'big.test', queries: ['big bank'] }] };
  const d2 = { ...data, accounts: [one] };
  const p = personas[0];
  assert.equal(accountsFor({ ...p, city: 'Denver' }, d2)[0].id, 'local');
  assert.equal(accountsFor({ ...p, city: 'Boston' }, d2)[0].id, 'big');
});
