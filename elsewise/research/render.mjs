// Renders research/register.json as docs/research-register.md.
// Usage: node research/render.mjs            (writes the page)
//        node research/render.mjs --check    (exits 1 if the page is stale)
// SPDX-License-Identifier: GPL-3.0-or-later

import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(root, 'docs', 'research-register.md');

export function render(reg) {
  const cell = (s) => String(s ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' ');
  const src = (e) => (e.sources.length ? e.sources.map((s) => (s.url ? `[${s.cite}](${s.url})` : s.cite)).join('; ') : '_none_');
  const code = (e) => e.usedIn.map((u) => `\`${u.file}\``).join(', ');
  const counts = Object.keys(reg._kinds).map((k) => `${reg.entries.filter((e) => e.kind === k).length} ${k}`).join(', ');
  const lines = [
    '# Research register',
    '',
    '<!-- Generated from research/register.json by `node research/render.mjs`. Edit the JSON, not this page. -->',
    '',
    'Every behaviour number Elsewise uses, where it comes from and how strong the evidence is. The data lives in [`research/register.json`](../research/register.json); change it in the same commit as any behaviour number.',
    '',
    `**${reg.entries.length} entries:** ${counts}.`,
    '',
    '**Kinds:** ' + Object.entries(reg._kinds).map(([k, v]) => `*${k}*: ${v}`).join(' '),
    '',
    `**Verified:** ${reg._verified}`,
    '',
  ];
  const areas = [...new Set(reg.entries.map((e) => e.area))];
  for (const area of areas) {
    lines.push(`## ${area}`, '', '| What | Finding | Elsewise uses | Kind | Source | Verified | Code |', '|---|---|---|---|---|---|---|');
    for (const e of reg.entries.filter((x) => x.area === area)) {
      const what = e.notes ? `**${e.id}**<br>${cell(e.notes)}` : `**${e.id}**`;
      lines.push(`| ${what} | ${cell(e.finding)} | ${cell(e.ourValue)} | ${e.kind} | ${cell(src(e))} | ${cell(e.verified)} | ${code(e)} |`);
    }
    lines.push('');
  }
  lines.push('## To do', '', `- Assumptions to test first: ${reg.entries.filter((e) => e.kind === 'assumption').map((e) => e.id).join(', ') || 'none'}.`, `- Cited but not yet re-read in the original: ${reg.entries.filter((e) => e.verified === 'cited').length} of ${reg.entries.length}.`, '');
  return lines.join('\n');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const reg = JSON.parse(readFileSync(join(root, 'research', 'register.json'), 'utf8'));
  const page = render(reg);
  if (process.argv.includes('--check')) {
    const cur = readFileSync(OUT, 'utf8');
    if (cur !== page) {
      console.error('docs/research-register.md is stale: run node research/render.mjs');
      process.exit(1);
    }
  } else writeFileSync(OUT, page);
}
