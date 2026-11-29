// Verification pass for the fun-fact database. Run before build-facts.mjs.
//
// A. Official records — for every site whose Wikidata item links a 文化庁 国指定文化財等データベース record
//    (P4275), fetch that record once (cached in data/raw/kunishitei/) and check that the official 所在地
//    is the municipality Wikidata puts it in. The official 種別 / 特別区分 / 指定年月日 are kept so the build
//    can state the designation from the official record. → data/work/official-checks.json
// B. Curated facts — schema lint, valid unit code, allowed source, and for facts based on a JTA
//    Sightseeing Database entry: the entry exists, it is located in that municipality, and every number and
//    every 「quoted name」 in the Japanese fact text occurs in the entry's text. → data/work/curated-checks.json
//
//   node scripts/verify-facts.mjs [--no-fetch]
import fs from 'node:fs';
import path from 'node:path';
import { resolveMany, byCode, prefName } from './lib/resolve-unit.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const UA = 'KyouchiGeographyBuild/1.0 (offline educational atlas; build script)';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const readJson = (p, d = {}) => (fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8').replace(/^﻿/, '')) : d);
const WORK = path.join(ROOT, 'data/work');
fs.mkdirSync(WORK, { recursive: true });
const noFetch = process.argv.includes('--no-fetch');

// ================= A. official records =================
const sites = readJson(path.join(ROOT, 'data/raw/wikidata/sites.json'));
const units6 = new Map([...byCode.values()].filter((u) => u.code6).map((u) => [u.code6, u]));
const KDIR = path.join(ROOT, 'data/raw/kunishitei');
fs.mkdirSync(KDIR, { recursive: true });
// national designations the build states (国宝, 重要文化財, 史跡/名勝/天然記念物 and their 特別 ranks, 重伝建, 重要文化的景観)
const NATIONAL_QIDS = new Set(['Q1139795', 'Q26764449', 'Q94987823', 'Q96207459', 'Q850649', 'Q64576748', 'Q30834580', 'Q123130241', 'Q11414752', 'Q122904442', 'Q23790', 'Q1188622', 'Q43113623', 'Q9259']);
const want = new Map(); // kuni id → { units:Set, ja }
for (const [code6, list] of Object.entries(sites)) {
  const u = units6.get(code6);
  if (!u) continue;
  for (const it of Object.values(list)) if (it.kuni && it.heritage.some((h) => NATIONAL_QIDS.has(h))) {
    const w = want.get(it.kuni) ?? { units: new Set(), ja: it.ja };
    w.units.add(u.code);
    want.set(it.kuni, w);
  }
}
const field = (t, k) => (t.match(new RegExp(k + '\\s*：\\s*(.*?)\\s+(?:[^\\s：]{1,14}\\s*：|写真一覧|関連情報|詳細解説)')) ?? [])[1]?.trim() ?? '';
async function record(id) {
  const f = path.join(KDIR, id.replace('/', '_') + '.json');
  if (fs.existsSync(f)) return JSON.parse(fs.readFileSync(f, 'utf8'));
  if (noFetch) return null;
  for (let t = 0; t < 3; t++) {
    try {
      const r = await fetch(`https://kunishitei.bunka.go.jp/heritage/detail/${id}`, { headers: { 'User-Agent': UA } });
      if (r.status === 404) { fs.writeFileSync(f, 'null'); return null; }
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const t = (await r.text()).replace(/<script[\s\S]*?<\/script>/g, '').replace(/<style[\s\S]*?<\/style>/g, '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ');
      const section = (t.match(/・・・国宝、重要文化財\s+(.+?)\s+主情報/) ?? [])[1] ?? '';
      const rec = { section, name: field(t, '名称'), type1: field(t, '種別１'), type2: field(t, '種別２'), special: field(t, '特別区分'), date: field(t, '指定年月日'), specialDate: field(t, '特別指定年月日'), pref: field(t, '所在都道府県'), loc: field(t, '所在地（市区町村）') || field(t, '所在地'), era: field(t, '時代'), year: field(t, '西暦') };
      fs.writeFileSync(f, JSON.stringify(rec));
      await sleep(400);
      return rec;
    } catch (e) {
      await sleep(3000 * (t + 1));
    }
  }
  return null;
}
const checks = readJson(path.join(WORK, 'official-checks.json'));
let i = 0, ok = 0, bad = 0, missing = 0;
if (!process.argv.includes('--curated-only')) for (const [id, w] of want) {
  const rec = await record(id);
  if (++i % 200 === 0) console.log('official', i, '/', want.size);
  if (!rec || !rec.loc) { missing++; delete checks[id]; continue; }
  const pcs = Object.keys(prefName).filter((c) => rec.pref.includes(prefName[c]));
  const found = resolveMany(rec.loc, pcs);
  // a ward record also confirms its designated city, and vice versa
  const expand = new Set(found.flatMap((c) => [c, byCode.get(c)?.parent].filter(Boolean)));
  const claimed = [...w.units];
  // a ward claim is consistent with an official record that only names the city
  const confirmed = claimed.filter((c) => expand.has(c) || (byCode.get(c)?.children ?? []).some((k) => expand.has(k)) || found.includes(byCode.get(c)?.parent));
  // parts we could not resolve (often pre-merger names such as 安土町) — such records never cause a drop
  const unresolved = rec.loc.split(/[、,，・]/).filter((x) => x.trim() && !resolveMany(x, pcs).length).length;
  checks[id] = { ok: confirmed.length > 0, units: confirmed, claimed, official: found, unresolved, section: rec.section, name: rec.name, type1: rec.type1, special: rec.special, date: rec.date, specialDate: rec.specialDate, year: rec.year, loc: rec.loc };
  confirmed.length ? ok++ : bad++;
}
if (!process.argv.includes('--curated-only')) fs.writeFileSync(path.join(WORK, 'official-checks.json'), JSON.stringify(checks));
console.log('official records', { total: want.size, confirmed: ok, locationMismatch: bad, unavailable: missing });

// ================= B. curated facts =================
const CATS = ['landmark', 'history', 'nature', 'festival', 'food', 'craft', 'people', 'culture', 'architecture', 'record', 'geography'];
const ALLOWED = [/^https:\/\/www\.mlit\.go\.jp\/tagengo-db\//, /\.lg\.jp\//, /\.go\.jp\//, /^https:\/\/[^/]+\.(?:city|town|vill)\.[^/]+\.jp\//, /^https:\/\/[^/]+\.(?:or|jp|com|net|org|travel)\//];
const tg = readJson(path.join(ROOT, 'data/raw/tagengo/entries.json'), []);
const tgById = new Map(tg.map((e) => [e.id, e]));
const norm = (s) => s.normalize('NFKC').replace(/[,，\s]/g, '');
// user-generated or derivative sites are not acceptable primary sources
const DENY = /wikipedia\.org|wikiwand|ameblo|note\.com|hatena|fc2\.com|livedoor|tripadvisor|4travel|jalan\.net|tabelog|youtube|x\.com|twitter|instagram|facebook/;
const SRC = path.join(ROOT, 'data/raw/sources');
fs.mkdirSync(SRC, { recursive: true });
const hashName = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return (h >>> 0).toString(16) + '-' + s.length; };
/** Plain text of a cited web page (cached in data/raw/sources/). null if it cannot be fetched. */
async function sourceText(url) {
  const f = path.join(SRC, hashName(url) + '.txt');
  if (fs.existsSync(f)) return fs.readFileSync(f, 'utf8');
  if (noFetch) return null;
  for (let tries = 0; tries < 2; tries++) {
    try {
      const r = await fetch(url, { headers: { 'User-Agent': UA, 'Accept-Language': 'ja,en' }, redirect: 'follow' });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const buf = Buffer.from(await r.arrayBuffer());
      const head = buf.subarray(0, 4000).toString('latin1');
      const cs = ((r.headers.get('content-type') ?? '').match(/charset=([\w-]+)/i)?.[1] ?? head.match(/charset=["']?([\w-]+)/i)?.[1] ?? 'utf-8').toLowerCase();
      let html;
      try { html = new TextDecoder(/sjis|shift/.test(cs) ? 'shift_jis' : /euc/.test(cs) ? 'euc-jp' : cs).decode(buf); } catch { html = buf.toString('utf8'); }
      const text = html.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ');
      fs.writeFileSync(f, text);
      await sleep(500);
      return text;
    } catch (e) {
      await sleep(2000);
    }
  }
  return null; // not cached: retried on the next run
}
const curatedDir = path.join(ROOT, 'data/curated');
const onlyFile = process.argv.includes('--file') ? process.argv[process.argv.indexOf('--file') + 1] : null;
const files = (fs.existsSync(curatedDir) ? fs.readdirSync(curatedDir).filter((f) => f.endsWith('.json')) : []).filter((f) => !onlyFile || f === path.basename(onlyFile));
const results = {};
const ids = new Set();
let nOk = 0, nBad = 0;
for (const file of files) {
  const data = readJson(path.join(curatedDir, file));
  for (const [code, list] of Object.entries(data)) {
    if (code.startsWith('_')) continue;
    for (const c of list) {
      const p = [];
      const u = byCode.get(code);
      if (!u) p.push('unknown unit code ' + code);
      if (!c.id) p.push('missing id');
      else if (ids.has(c.id)) p.push('duplicate id');
      ids.add(c.id);
      for (const k of ['ja', 'en', 'category', 'sourceName', 'sourceUrl']) if (!c[k]) p.push('missing ' + k);
      if (c.category && !CATS.includes(c.category)) p.push('bad category ' + c.category);
      if (c.sourceUrl && !ALLOWED.some((r) => r.test(c.sourceUrl))) p.push('source not on an allowed domain');
      if (c.ja && c.ja.length > 160) p.push('ja text too long (' + c.ja.length + ')');
      if (c.en && c.en.length > 320) p.push('en text too long (' + c.en.length + ')');
      // location: the subject's Wikidata item (`about`) must be located in this unit (or its wards / parent city)
      const near = u ? new Set([code, u.parent, ...(u.children ?? [])].filter(Boolean).map((k) => byCode.get(k)?.code6)) : new Set();
      const aboutOk = c.about ? [...near].some((c6) => sites[c6]?.[c.about]) : null;
      if (c.about && !aboutOk) p.push(`subject ${c.about} is not located in ${u?.fullName ?? code} according to Wikidata`);
      // ---- source text: JTA entries come from the bulk data; any other page is fetched once and cached ----
      const urls = [c.sourceUrl, ...(c.more ?? []).map((x) => x.url)].filter(Boolean);
      if (urls.some((s) => DENY.test(s))) p.push('source is user-generated / not an acceptable source');
      const texts = [];
      let primaryJta = null;
      for (const url of urls) {
        const jid = url.match(/tagengo-db\/(?:en\/)?((?:H30|R\d)-\d{5})\.html/)?.[1];
        if (jid) {
          const e = tgById.get(jid);
          if (!e) { p.push('JTA entry not found ' + jid); continue; }
          if (url === c.sourceUrl) primaryJta = e;
          texts.push(e.titleJa + e.bodyJa);
        } else {
          const t = await sourceText(url);
          if (t == null) p.push('source could not be fetched: ' + url);
          else texts.push(t);
        }
      }
      if (primaryJta) {
        const e = primaryJta;
        const sameArea = e.unit && (e.unit === code || byCode.get(e.unit)?.parent === code || u?.parent === e.unit);
        if (!sameArea && !aboutOk && !c.locationNote) p.push(`JTA entry is addressed to ${byCode.get(e.unit)?.fullName ?? e.address ?? '?'}; add \`about\` (Wikidata item located here) or a locationNote`);
      } else if (!aboutOk && !c.locationNote) p.push('non-JTA source: add `about` or a locationNote saying how the location was confirmed');
      if (texts.length) {
        const body = norm(texts.join(' '));
        for (const n of norm(c.ja).match(/\d+(?:\.\d+)?/g) ?? []) if (!body.includes(n)) p.push('number not in source: ' + n);
        for (const q of c.ja.match(/「([^」]+)」/g) ?? []) if (!body.includes(norm(q.slice(1, -1)))) p.push('quoted name not in source: ' + q);
        if (c.title?.ja && !body.includes(norm(c.title.ja).replace(/[（(].*$/, '').slice(0, 4))) p.push('title not in source: ' + c.title.ja);
      }      results[c.id ?? `${code}-?`] = { ok: p.length === 0, problems: p, code, file };
      p.length ? nBad++ : nOk++;
    }
  }
}
if (!onlyFile) fs.writeFileSync(path.join(WORK, 'curated-checks.json'), JSON.stringify(results, null, 1)); // --file: report only
console.log('curated facts', { ok: nOk, problems: nBad });
for (const [id, r] of Object.entries(results)) if (!r.ok) console.log('  ', id, r.problems.join('; '));
