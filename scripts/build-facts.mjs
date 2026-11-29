// Compile the fact database: data/facts/**/*.json  →  public/data/facts.json (loaded by the app at runtime).
//
// Source files are plain JSON, one object keyed by municipality code (5-digit Kyōchi code or 6-digit
// 全国地方公共団体コード). See data/facts/README.md for the format. Files/keys starting with "_" are ignored,
// except an optional top-level "_source": {name,url} used as the default source for every fact in that file.
//
// The build validates, fills in default priorities, removes duplicates, lets designated cities borrow facts
// from their wards, sorts by priority and writes a short report (data/facts-report.md).
//
//   node scripts/build-facts.mjs [--strict]      (--strict: exit 1 on any validation error)
import fs from 'node:fs';
import path from 'node:path';
import { units, byCode } from './lib/resolve-unit.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const SRC = path.join(ROOT, 'data/facts');
const strict = process.argv.includes('--strict');

export const CATEGORIES = ['landmark', 'history', 'nature', 'festival', 'food', 'craft', 'industry', 'people', 'culture', 'architecture', 'record', 'other', 'geography', 'statistics'];
/** default priority when a fact doesn't set one: 3 hand-written, 2 specific/interesting, 1 generic mention, 0 statistic */
const defaultPriority = (f) => (f.category === 'statistics' ? 0 : f.category === 'geography' ? 1 : 2);

const byCode6 = new Map(units.filter((u) => u.code6).map((u) => [u.code6, u]));
const errors = [];
const warn = (file, code, msg) => errors.push(`${path.relative(SRC, file)} ${code}: ${msg}`);
const norm = (s) => (s ?? '').normalize('NFKC').replace(/[\s・･()（）「」『』【】\[\].,、。'"-]/g, '').toLowerCase();

function* walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name.startsWith('_')) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) yield* walk(p);
    else if (e.name.endsWith('.json')) yield p;
  }
}

/** facts[code] = list; later files override earlier ones on the same id */
const facts = {};
const files = [...walk(SRC)].sort();
for (const file of files) {
  const obj = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, ''));
  const defSource = obj._source ?? null;
  for (const [key, list] of Object.entries(obj)) {
    if (key.startsWith('_')) continue;
    const u = byCode.get(key) ?? byCode6.get(key);
    if (!u) { warn(file, key, 'unknown municipality code'); continue; }
    if (!Array.isArray(list)) { warn(file, key, 'value must be an array of facts'); continue; }
    for (const raw of list) {
      const f = { ...raw };
      f.source ??= defSource;
      if (!f.id) { warn(file, key, 'fact without id'); continue; }
      if (typeof f.text === 'string') f.text = { ja: f.text };
      if (!f.text?.ja && !f.text?.en) { warn(file, key, `${f.id}: needs text.ja or text.en`); continue; }
      if (!f.source?.name) { warn(file, key, `${f.id}: needs source.name`); continue; }
      if (!CATEGORIES.includes(f.category)) { if (f.category) warn(file, key, `${f.id}: unknown category "${f.category}" → other`); f.category = 'other'; }
      if (typeof f.priority !== 'number') f.priority = defaultPriority(f);
      f.verification ??= 'unverified';
      const list2 = (facts[u.code] ??= []);
      const i = list2.findIndex((x) => x.id === f.id);
      if (i >= 0) list2[i] = f; else list2.push(f);
    }
  }
}

// ---- duplicates: same Wikidata item or same title within a municipality → keep the higher-priority fact ----
let dupes = 0;
for (const [code, list] of Object.entries(facts)) {
  const keep = [];
  const seen = new Map();
  for (const f of [...list].sort((a, b) => b.priority - a.priority)) {
    const keys = [f.qid && 'q:' + f.qid, f.title && 't:' + norm(f.title.ja ?? f.title.en)].filter(Boolean);
    if (keys.some((k) => seen.has(k))) { dupes++; continue; }
    keys.forEach((k) => seen.set(k, f));
    keep.push(f);
  }
  facts[code] = keep;
}

// ---- designated cities without facts of their own: show up to 12 of their wards' best facts, labelled ----
for (const u of units.filter((x) => x.children)) {
  const own = (facts[u.code] ??= []);
  if (own.length) continue;
  const seen = new Set(own.map((f) => f.qid).filter(Boolean));
  const fromWards = u.children
    .flatMap((c) => (facts[c] ?? []).filter((f) => f.priority >= 1 && f.category !== 'geography').map((f) => ({ f, ward: byCode.get(c) })))
    .sort((a, b) => b.f.priority - a.f.priority);
  let n = 0;
  for (const { f, ward } of fromWards) {
    if (n >= 12) break;
    if (f.qid && seen.has(f.qid)) continue;
    if (f.qid) seen.add(f.qid);
    own.push({ ...f, id: `${u.code}-via-${f.id}`, ward: ward.code, text: { ja: f.text.ja && `【${ward.name}】${f.text.ja}`, en: f.text.en && `[${ward.en ?? ward.name}] ${f.text.en}` } });
    n++;
  }
  if (!own.length) delete facts[u.code];
}

// ---- finalise: highest priority first ----
const counts = { facts: 0, units: 0, byPriority: {}, byCategory: {}, byVerification: {} };
for (const list of Object.values(facts)) {
  list.sort((a, b) => b.priority - a.priority);
  counts.units++;
  for (const f of list) {
    counts.facts++;
    counts.byPriority[f.priority] = (counts.byPriority[f.priority] ?? 0) + 1;
    counts.byCategory[f.category] = (counts.byCategory[f.category] ?? 0) + 1;
    counts.byVerification[f.verification] = (counts.byVerification[f.verification] ?? 0) + 1;
  }
}
fs.writeFileSync(path.join(ROOT, 'public/data/facts.json'), JSON.stringify({ meta: { builtAt: new Date().toISOString(), schema: 3, counts }, facts }));

// ---- short report ----
const shown = (code) => (facts[code] ?? []).filter((f) => f.priority >= 1).length;
const muni = units;
const none = muni.filter((u) => !facts[u.code]?.length);
const statsOnly = muni.filter((u) => facts[u.code]?.length && !shown(u.code));
const table = (o) => Object.entries(o).sort((a, b) => b[1] - a[1]).map(([k, v]) => `| ${k} | ${v} |`).join('\n');
const report = `# Fact database report

Built ${new Date().toISOString().slice(0, 10)} from ${files.length} source files in \`data/facts/\`.

- Units with facts: ${counts.units} of ${muni.length}
- Facts: ${counts.facts} (duplicates removed: ${dupes})
- Units with no facts at all: ${none.length}
- Units with only statistics (priority 0): ${statsOnly.length}
- Validation problems: ${errors.length}

## By priority
| priority | facts |
|---|---|
${table(counts.byPriority)}

## By category
| category | facts |
|---|---|
${table(counts.byCategory)}

## By verification
| verification | facts |
|---|---|
${table(counts.byVerification)}
${errors.length ? `\n## Validation problems\n${errors.slice(0, 200).map((e) => `- ${e}`).join('\n')}\n` : ''}`;
fs.writeFileSync(path.join(ROOT, 'data/facts-report.md'), report);

console.log(`facts ${counts.facts} in ${counts.units} units · duplicates removed ${dupes} · problems ${errors.length}`);
for (const e of errors.slice(0, 20)) console.warn('  ' + e);
if (strict && errors.length) process.exit(1);
