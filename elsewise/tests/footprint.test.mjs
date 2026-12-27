import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Threat map round 3, proposal 3: a page can probe chrome-extension://<id>/<file>
// for web-accessible resources, and declared content scripts leave marks in
// every page. Elsewise injects only into its own noise tab, on demand, so the
// manifest must never gain either.
test('manifest exposes nothing a page could probe (zero footprint)', () => {
  const m = JSON.parse(readFileSync(new URL('../extension/manifest.json', import.meta.url), 'utf8'));
  assert.equal(m.web_accessible_resources, undefined, 'web_accessible_resources would let any page detect Elsewise');
  assert.equal(m.content_scripts, undefined, 'declared content scripts run in every page; inject into the noise tab only');
  assert.equal(m.externally_connectable, undefined, 'no page or other extension may message Elsewise');
});
