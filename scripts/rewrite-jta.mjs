// Short own-words facts from the Japan Tourism Agency database (one per municipality).
//
//   node scripts/rewrite-jta.mjs prepare [--size 50]   → data/work/jta-rewrite/batch-N.json  (input for the writer)
//   (writer produces data/work/jta-rewrite/out-N.json:  [{ "id", "category", "title":{ja,en}, "ja", "en" }])
//   node scripts/rewrite-jta.mjs merge                 → checks every rewrite, writes data/rewrites/jta.json
//   node scripts/build-one-fact.mjs && node scripts/build-facts.mjs
//
// Location rule: an entry is only used if its text names the municipality (or its title is the landmark already
// chosen for it), because entries carry the address of the council that wrote them, not of the subject.
import fs from 'node:fs';
import path from 'node:path';
import { units, byCode } from './lib/resolve-unit.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const WORK = path.join(ROOT, 'data/work/jta-rewrite');
const read = (p, d = {}) => (fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8').replace(/^﻿/, '')) : d);
const entries = Object.values(read(path.join(ROOT, 'data/archive/facts-v2/raw/tagengo/entries.json'), []));
const byId = new Map(entries.map((e) => [e.id, e]));
const SRC_NAME = '観光庁 地域観光資源の多言語解説文データベース';
const CATS = ['landmark', 'history', 'nature', 'festival', 'food', 'craft', 'industry', 'people', 'culture', 'architecture', 'record', 'other'];
const mode = process.argv[2];

if (mode === 'prepare') {
  const size = Number(process.argv[process.argv.indexOf('--size') + 1]) || 50;
  const chosen = read(path.join(ROOT, 'data/facts/landmarks.json'));
  const LODGING = /宿泊|ホテル|旅館|案内板|看板|トイレ|駐車場/;
  const stem = (u) => u.name.replace(/(市|町|村|区)$/, '');
  const per = {};
  for (const e of entries) if (e.unit && e.id && e.titleJa && e.bodyJa && !LODGING.test(`${e.genre ?? ''}${e.titleJa}`)) (per[e.unit] ??= []).push(e);
  const items = [];
  for (const [code, list] of Object.entries(per)) {
    const u = byCode.get(code);
    if (!u) continue;
    const landmark = chosen[code]?.[0]?.title?.ja;
    const s = stem(u);
    const ok = list.filter((e) => (landmark && e.titleJa.includes(landmark)) || (s.length >= 2 && (e.bodyJa.includes(s) || e.titleJa.includes(s))));
    // prefer the chosen landmark, then texts that are about a specific sight rather than the whole area
    ok.sort((a, b) => (landmark && b.titleJa.includes(landmark)) - (landmark && a.titleJa.includes(landmark)) || a.bodyJa.length - b.bodyJa.length);
    const e = ok[0];
    if (!e) continue;
    items.push({ id: e.id, place: u.fullName, placeEn: u.en ?? null, titleJa: e.titleJa, titleEn: e.titleEn || null, text: e.bodyJa.replace(/\s+/g, ' ').slice(0, 380) });
  }
  fs.rmSync(WORK, { recursive: true, force: true });
  fs.mkdirSync(WORK, { recursive: true });
  for (let i = 0; i * size < items.length; i++) fs.writeFileSync(path.join(WORK, `batch-${i + 1}.json`), JSON.stringify(items.slice(i * size, (i + 1) * size), null, 0));
  console.log(`${items.length} municipalities with a usable text, ${Math.ceil(items.length / size)} batches in ${path.relative(ROOT, WORK)}`);
} else if (mode === 'merge') {
  const unitOf = new Map(entries.map((e) => [e.id, e.unit]));
  const nums = (s) => (s.match(/\d[\d,.]*/g) ?? []).map((n) => n.replace(/,/g, '').replace(/\.$/, ''));
  const out = {};
  const bad = [];
  for (const f of fs.readdirSync(WORK).filter((x) => x.startsWith('out-'))) {
    for (const r of read(path.join(WORK, f), [])) {
      const e = byId.get(r.id);
      const why = [];
      if (!e) why.push('unknown id');
      else {
        const src = (e.titleJa + e.bodyJa + (e.titleEn ?? '') + (e.bodyEn ?? '')).replace(/,/g, '');
        if (!r.ja || r.ja.length > 130) why.push('ja length');
        if (!r.en || r.en.length > 300) why.push('en length');
        for (const n of nums((r.ja ?? '') + ' ' + (r.en ?? ''))) if (!src.includes(n)) why.push('number ' + n);
        for (const q of (r.ja ?? '').match(/「[^」]+」/g) ?? []) if (!src.includes(q.slice(1, -1))) why.push('quote ' + q);
        // not a copy: no 25-character run taken verbatim from the source
        for (let i = 0; i + 25 <= (r.ja ?? '').length; i++) if (e.bodyJa.includes(r.ja.slice(i, i + 25))) { why.push('copied'); break; }
      }
      if (why.length) { bad.push(`${r.id}: ${why.join(', ')}`); continue; }
      const code = unitOf.get(r.id);
      out[code] = [{
        id: `${code}-jta-${r.id}`, category: CATS.includes(r.category) ? r.category : 'landmark', priority: 3,
        title: r.title?.ja ? r.title : { ja: e.titleJa, en: e.titleEn || null },
        text: { ja: r.ja, en: r.en },
        source: { name: SRC_NAME, url: `https://www.mlit.go.jp/tagengo-db/${r.id}.html` }, verification: 'curated',
      }];
    }
  }
  fs.mkdirSync(path.join(ROOT, 'data/rewrites'), { recursive: true });
  fs.writeFileSync(path.join(ROOT, 'data/rewrites/jta.json'), JSON.stringify(out, null, 1) + '\n');
  console.log(`accepted ${Object.keys(out).length}, rejected ${bad.length}`);
  for (const b of bad) console.log('  ' + b);
} else {
  console.log('usage: node scripts/rewrite-jta.mjs prepare|merge');
}
