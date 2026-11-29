// One-time migration: schema-2 build (public/data/facts.json) → schema-3 source files data/facts/base/<pref>.json.
// Kept for the record. Every existing fact is preserved and given a category + priority; the 【ward】 copies that
// designated cities borrowed from their wards are dropped because scripts/build-facts.mjs now derives them.
//   node data/archive/facts-v2/scripts/migrate-to-v3.mjs
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '../../../..');
const src = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/archive/facts-v2/raw/facts-v2-build.json'), 'utf8'));
const OUT = path.join(ROOT, 'data/facts/base');
fs.mkdirSync(OUT, { recursive: true });

function convert(f) {
  let category = f.category ?? 'other';
  let priority;
  if (f.tier === 'basic') { category = 'statistics'; priority = 0; }
  else if (f.verification === 'curated') priority = 3;
  else if (f.type === 'site') priority = f.verification === 'official' || (f.designation && f.designation !== 'notable') ? 2 : 1;
  else if (f.type === 'born') priority = 2;
  else priority = 1; // geography curiosities: highest point, island, largest/smallest area, many islands
  const g = { id: f.id, category, priority };
  if (f.title) g.title = f.title;
  g.text = f.text;
  g.source = f.source;
  if (f.more?.length) g.more = f.more;
  if (f.period) g.period = f.period;
  g.verification = f.verification;
  if (f.qid) g.qid = f.qid;
  return g;
}

const byPref = {};
let n = 0;
for (const [code, list] of Object.entries(src.facts)) {
  const out = list.filter((f) => !f.id.includes('-via-')).map(convert);
  if (!out.length) continue;
  (byPref[code.slice(0, 2)] ??= {})[code] = out;
  n += out.length;
}
for (const [p, obj] of Object.entries(byPref)) fs.writeFileSync(path.join(OUT, `${p}.json`), JSON.stringify(obj, null, 1) + '\n');
console.log('migrated', n, 'facts into', Object.keys(byPref).length, 'files');
