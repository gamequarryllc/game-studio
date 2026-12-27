import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { render } from '../research/render.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const reg = JSON.parse(readFileSync(join(root, 'research', 'register.json'), 'utf8'));

test('research register: every entry is complete and points at live code', () => {
  const ids = new Set();
  for (const e of reg.entries) {
    assert.ok(!ids.has(e.id), `duplicate id ${e.id}`);
    ids.add(e.id);
    for (const k of ['area', 'finding', 'ourValue', 'kind', 'verified', 'added']) assert.ok(e[k], `${e.id}: missing ${k}`);
    assert.ok(e.kind in reg._kinds, `${e.id}: unknown kind ${e.kind}`);
    if (e.kind === 'study' || e.kind === 'derived') assert.ok(e.sources.length, `${e.id}: a ${e.kind} entry needs a source`);
    assert.ok(e.usedIn.length, `${e.id}: say where it is used`);
    for (const u of e.usedIn) {
      const f = join(root, u.file);
      assert.ok(existsSync(f), `${e.id}: ${u.file} is gone`);
      assert.ok(readFileSync(f, 'utf8').includes(u.symbol), `${e.id}: "${u.symbol}" no longer in ${u.file}`);
    }
  }
});

test('research register page is up to date (node research/render.mjs)', () => {
  assert.equal(readFileSync(join(root, 'docs', 'research-register.md'), 'utf8'), render(reg));
});
