// Import facts from a CSV / TSV / Excel dataset into data/facts/imports/<name>.json.
//
//   node scripts/import-facts.mjs --headers <file> [--sheet N|name] [--header-row N]   list the columns
//   node scripts/import-facts.mjs <config.json> [--file <dataset>] [--dry-run]         run an import
//   node scripts/build-facts.mjs                                                       then rebuild facts.json
//
// The config says which columns hold what (see data/import-configs/example.config.json):
//   name, file, sheet, headerRow, columns{code|address|pref, titleJa, titleEn, textJa, textEn, category, url, period, id},
//   source{name, url}, id, category, categoryMap, priority, verification, filter{column, include[], exclude[]},
//   maxLength{ja, en}
// Templates such as "https://example.jp/spot/{ID}.html" are filled from the row's columns.
//
// Each row is placed by its municipality code column (5- or 6-digit) or, failing that, by its address.
// Rows already present (same id, or same title / same text in that municipality in any other data/facts file)
// are skipped, so re-running an import is safe. Rows that can't be placed are listed in
// data/work/import-<name>-unresolved.csv. Every fact keeps its source name and URL.
//
// Licensing: only import datasets whose terms allow reuse, and follow them (some forbid altering text — then
// leave maxLength at 0 so descriptions are kept whole).
import fs from 'node:fs';
import path from 'node:path';
import { readTable } from './lib/table.mjs';
import { byCode, units, prefName, resolveAddress } from './lib/resolve-unit.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const args = process.argv.slice(2);
const opt = (k) => (args.includes(k) ? args[args.indexOf(k) + 1] : undefined);

// ---- column listing helper ----
if (args[0] === '--headers') {
  const rows = readTable(args[1], opt('--sheet') ?? 1);
  const h = Number(opt('--header-row') ?? 1) - 1;
  rows[h].forEach((c, i) => console.log(`${i}\t${c}\t${(rows[h + 1]?.[i] ?? '').slice(0, 60).replace(/\s+/g, ' ')}`));
  console.log(`${rows.length - h - 1} data rows`);
  process.exit(0);
}

const cfgPath = args.find((a) => a.endsWith('.json'));
if (!cfgPath) { console.error('usage: node scripts/import-facts.mjs <config.json> [--file <dataset>] [--dry-run]\n       node scripts/import-facts.mjs --headers <file> [--sheet N]'); process.exit(1); }
const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8').replace(/^﻿/, ''));
const file = opt('--file') ?? path.resolve(path.dirname(cfgPath), cfg.file ?? '');
const name = cfg.name ?? path.basename(cfgPath).replace(/\.config\.json$|\.json$/, '');
const OUT = path.join(ROOT, 'data/facts/imports', `${name}.json`);
const C = cfg.columns ?? {};

// ---- read ----
const rows = readTable(file, cfg.sheet ?? 1);
const hr = (cfg.headerRow ?? 1) - 1;
const head = rows[hr].map((s) => String(s).trim());
const missing = Object.entries(C).filter(([, col]) => col && !head.includes(col));
if (missing.length) { console.error('columns not found:', missing.map(([k, c]) => `${k}="${c}"`).join(', '), '\navailable:', head.join(' | ')); process.exit(1); }
const records = rows.slice(hr + 1).map((r) => Object.fromEntries(head.map((h, i) => [h, String(r[i] ?? '').trim()])));
const get = (rec, key) => (C[key] ? rec[C[key]] : '') || '';
const fill = (tpl, rec) => (tpl ? tpl.replace(/\{([^}]+)\}/g, (_, k) => rec[k] ?? '') : null);

// ---- existing facts (for duplicate checks), excluding this import's own previous output ----
const norm = (s) => (s ?? '').normalize('NFKC').replace(/[\s・･()（）「」『』【】\[\].,、。'"-]/g, '').toLowerCase();
const seenId = new Set();
const seenKey = new Set(); // code|title  and  code|text-prefix
const remember = (code, f) => {
  seenId.add(f.id);
  for (const t of [f.title?.ja, f.title?.en]) if (t) seenKey.add(`${code}|t|${norm(t)}`);
  for (const t of [f.text?.ja, f.text?.en]) if (t) seenKey.add(`${code}|x|${norm(t).slice(0, 40)}`);
};
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : e.name.endsWith('.json') && !e.name.startsWith('_') ? [path.join(d, e.name)] : []));
for (const p of walk(path.join(ROOT, 'data/facts'))) {
  if (path.resolve(p) === path.resolve(OUT)) continue;
  for (const [code, list] of Object.entries(JSON.parse(fs.readFileSync(p, 'utf8').replace(/^﻿/, '')))) if (Array.isArray(list)) list.forEach((f) => remember(code, f));
}

// ---- helpers ----
const byCode6 = new Map(units.filter((u) => u.code6).map((u) => [u.code6, u]));
const prefByName = Object.fromEntries(Object.entries(prefName).map(([c, n]) => [n, c]));
function locate(rec) {
  const code = get(rec, 'code').replace(/\D/g, '');
  if (code) {
    const u = byCode.get(code) ?? byCode6.get(code) ?? byCode.get(code.slice(0, 5));
    if (u) return u.code;
  }
  const pref = get(rec, 'pref');
  const prefCode = /^\d{1,2}$/.test(pref) ? pref.padStart(2, '0') : prefByName[pref] ?? Object.entries(prefByName).find(([n]) => pref && n.startsWith(pref))?.[1] ?? null;
  return resolveAddress(get(rec, 'address'), prefCode);
}
function categoryOf(rec) {
  const raw = get(rec, 'category');
  for (const [k, v] of Object.entries(cfg.categoryMap ?? {})) if (raw.includes(k)) return v;
  return cfg.category ?? 'other';
}
// shorten at a sentence end when maxLength is set (0 / unset = keep whole text)
function clip(s, max) {
  if (!max || !s || s.length <= max) return s || null;
  const cut = s.slice(0, max);
  const i = Math.max(cut.lastIndexOf('。'), cut.lastIndexOf('. '), cut.lastIndexOf('！'), cut.lastIndexOf('? '));
  return i > max * 0.4 ? cut.slice(0, i + 1).trim() : cut.trim() + '…';
}
const hash = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return (h >>> 0).toString(36); };
const inc = (cfg.filter?.include ?? []), exc = (cfg.filter?.exclude ?? []);

// ---- convert ----
const out = {};
const unresolved = [];
const stats = { rows: records.length, imported: 0, filtered: 0, empty: 0, duplicate: 0, unresolved: 0 };
for (const rec of records) {
  if (cfg.filter?.column) {
    const v = rec[cfg.filter.column] ?? '';
    if ((inc.length && !inc.some((x) => v.includes(x))) || exc.some((x) => v.includes(x))) { stats.filtered++; continue; }
  }
  const text = { ja: clip(get(rec, 'textJa'), cfg.maxLength?.ja), en: clip(get(rec, 'textEn'), cfg.maxLength?.en) };
  const title = { ja: get(rec, 'titleJa') || null, en: get(rec, 'titleEn') || null };
  if (!text.ja && !text.en) { stats.empty++; continue; }
  const code = locate(rec);
  if (!code) { stats.unresolved++; unresolved.push(rec); continue; }
  const id = `${code}-${name}-${fill(cfg.id, rec) || get(rec, 'id') || hash((title.ja ?? '') + (text.ja ?? text.en))}`;
  const f = { id, category: categoryOf(rec) };
  if (cfg.priority != null) f.priority = cfg.priority;
  if (title.ja || title.en) f.title = title;
  f.text = text;
  f.source = { name: fill(cfg.source?.name, rec) || name, url: get(rec, 'url') || fill(cfg.source?.url, rec) || null };
  const period = get(rec, 'period');
  if (period) f.period = period;
  f.verification = cfg.verification ?? 'imported';
  const keys = [title.ja && `${code}|t|${norm(title.ja)}`, title.en && `${code}|t|${norm(title.en)}`, `${code}|x|${norm(text.ja ?? text.en).slice(0, 40)}`].filter(Boolean);
  if (seenId.has(id) || keys.some((k) => seenKey.has(k))) { stats.duplicate++; continue; }
  remember(code, f);
  (out[code] ??= []).push(f);
  stats.imported++;
}

console.log(`${name}:`, stats);
if (args.includes('--dry-run')) { console.log(JSON.stringify(Object.entries(out).slice(0, 2), null, 1)); process.exit(0); }
fs.mkdirSync(path.dirname(OUT), { recursive: true });
const sorted = Object.fromEntries(Object.keys(out).sort().map((k) => [k, out[k]]));
fs.writeFileSync(OUT, JSON.stringify({ _import: { file: path.basename(file), config: path.relative(ROOT, cfgPath), at: new Date().toISOString(), ...stats }, ...sorted }, null, 1) + '\n');
console.log('wrote', path.relative(ROOT, OUT));
if (unresolved.length) {
  const esc = (s) => (/[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  const p = path.join(ROOT, `data/work/import-${name}-unresolved.csv`);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, '﻿' + [head, ...unresolved.map((r) => head.map((h) => r[h]))].map((r) => r.map((v) => esc(v ?? '')).join(',')).join('\n'));
  console.log('unresolved rows →', path.relative(ROOT, p));
}
