// Produce research briefs for hand-curating facts for one prefecture. For every unit: population, the facts the
// build already has, the Wikidata items located there (for `about`), and the JTA Sightseeing Database entries
// addressed there (ID, title, address, Japanese text). Large prefectures are split into parts of ~`--chars`.
// A curator writes facts in their own words (see docs/fact-curation.md), then runs verify-facts + build-facts.
//
//   node scripts/curation-brief.mjs 26 [--max 900] [--chars 110000] [--units 25]
//   → data/work/briefs/26-p1.md, 26-p2.md, … and data/work/briefs/26.parts.json (units per part)
import fs from 'node:fs';
import path from 'node:path';
import { units } from './lib/resolve-unit.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const arg = (k, d) => (process.argv.includes(k) ? Number(process.argv[process.argv.indexOf(k) + 1]) : d);
const pref = process.argv[2];
if (!/^\d{2}$/.test(pref ?? '')) throw new Error('usage: node scripts/curation-brief.mjs <2-digit pref code>');
const max = arg('--max', 900), chars = arg('--chars', 110000), maxUnits = arg('--units', 25);
const readJson = (p, d = {}) => (fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8').replace(/^﻿/, '')) : d);
const entries = readJson(path.join(ROOT, 'data/raw/tagengo/entries.json'), []);
const facts = readJson(path.join(ROOT, 'public/data/facts.json')).facts;
const order = readJson(path.join(ROOT, 'public/data/order.json'));
const sites = readJson(path.join(ROOT, 'data/raw/wikidata/sites.json'));
const byUnit = {};
for (const e of entries) if (e.unit?.startsWith(pref)) (byUnit[e.unit] ??= []).push(e);

const target = (u, nJta) => {
  const pop = order[u.code] ?? 0;
  if (nJta >= 15) return '8–15 (major destination)';
  if (nJta >= 4 || pop >= 100000) return '4–8';
  if (pop < 20000) return '1–2 is fine (small / sparse)';
  return '2–4';
};
const sections = [];
for (const u of units.filter((x) => x.pref === pref)) {
  const es = byUnit[u.code] ?? [];
  const have = (facts[u.code] ?? []).filter((f) => f.tier !== 'basic' && !f.ward);
  const items = Object.values(sites[u.code6] ?? {}).sort((a, b) => b.sl - a.sl).slice(0, 40);
  let md = `## ${u.code} ${u.fullName}（${u.kana}）${u.en ? ` / ${u.en}` : ''} — ${u.kind}${u.parent ? `, ward of ${u.parent}` : ''}\n`;
  md += `population ≈ ${order[u.code]?.toLocaleString() ?? '?'} · JTA entries: ${es.length} · facts now: ${have.length} · target: ${target(u, es.length)}\n\n`;
  if (have.length) md += `Existing facts:\n${have.map((f) => `- [${f.category}/${f.verification}] ${f.text.ja}`).join('\n')}\n\n`;
  if (items.length) md += `Wikidata items located here (for \`about\`): ${items.map((i) => `${i.qid} ${i.ja}`).join(' · ')}\n\n`;
  for (const e of es) md += `### ${e.id} ${e.titleJa.replace(/\s+/g, ' ')} / ${e.titleEn.replace(/\s+/g, ' ')}\naddress: ${e.address ?? '?'} · genre: ${e.genre ?? '?'}\n\n${e.bodyJa.replace(/\r?\n+/g, ' ').slice(0, max)}\n\n`;
  sections.push({ code: u.code, md });
}
// pack into parts
const parts = [];
let cur = null;
for (const s of sections) {
  if (!cur || ((cur.len + s.md.length > chars || cur.codes.length >= maxUnits) && cur.codes.length)) parts.push((cur = { codes: [], md: '', len: 0 }));
  cur.codes.push(s.code);
  cur.md += s.md;
  cur.len += s.md.length;
}
const dir = path.join(ROOT, 'data/work/briefs');
fs.mkdirSync(dir, { recursive: true });
for (const f of fs.readdirSync(dir)) if (f.startsWith(pref + '-p') || f === `${pref}.md`) fs.unlinkSync(path.join(dir, f));
parts.forEach((p, i) => fs.writeFileSync(path.join(dir, `${pref}-p${i + 1}.md`), `# Curation brief — prefecture ${pref}, part ${i + 1}/${parts.length}\n\nFollow docs/fact-curation.md. Units in this part: ${p.codes.join(', ')}\n\n${p.md}`));
fs.writeFileSync(path.join(dir, `${pref}.parts.json`), JSON.stringify(parts.map((p, i) => ({ part: i + 1, file: `data/work/briefs/${pref}-p${i + 1}.md`, chars: p.len, units: p.codes }))));
console.log('brief', pref, 'parts', parts.length, parts.map((p) => p.len).join(','));
