// Pick ONE fact per municipality, preferring real landmarks and places; never statistics.
//
// Candidates, best first:
//   1. hand-written facts from the archived set
//   2. archived landmark facts (designated heritage / official records first, then the best-known item)
//   3. local landmarks from Wikidata (scripts/fetch-landmarks.mjs): castles, ruins, hot springs, museums,
//      mountains, islands, roadside stations, ancient shrines… then ordinary shrines/temples, then stations
//   0. own-words summaries of Japan Tourism Agency texts (data/rewrites/jta.json, from scripts/rewrite-jta.mjs)
//   4. a sight listed in the Japan Tourism Agency database (title only, linked to its entry)
//   5. a famous person born there, or a geography curiosity
// Designated cities take the best fact of the city itself or any of its wards.
//
//   node scripts/build-one-fact.mjs   → data/facts/landmarks.json   (then: node scripts/build-facts.mjs)
import fs from 'node:fs';
import path from 'node:path';
import { units, byCode } from './lib/resolve-unit.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const ARCH = path.join(ROOT, 'data/archive/facts-v2');
const read = (p, d = {}) => (fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8').replace(/^﻿/, '')) : d);

// ---- inputs ----
const base = {};
for (const f of fs.readdirSync(path.join(ARCH, 'base-v3'))) Object.assign(base, read(path.join(ARCH, 'base-v3', f)));
const sl = {}; // qid → sitelinks
for (const [k, list] of Object.entries(read(path.join(ARCH, 'raw/wikidata/sites.json')))) if (k !== '_done') for (const e of Object.values(list)) sl[e.qid] = e.sl;
const landmarks = read(path.join(ROOT, 'data/raw/wikidata/landmarks.json'));
const labels = read(path.join(ROOT, 'data/raw/wikidata/landmark-labels.json'));
const jta = {};
for (const e of Object.values(read(path.join(ARCH, 'raw/tagengo/entries.json'), []))) if (e.unit && e.id) (jta[e.unit] ??= []).push(e);

// ---- class tiers for local landmarks (matched against the Japanese class label) ----
const TIERS = [
  [3, /城|古墳|遺跡|史跡|温泉|博物館|美術館|資料館|記念館|島$|峠|^山$|岳|滝|湖|沼|湿原|庭園|自然公園|国定公園|道の駅|式内社|国幣社|官幣社|一宮|渓谷|峡谷|岬|鍾乳洞|洞窟|灯台|動物園|水族館|植物園|ダム|天然記念物|名勝|祭|高原|砂丘|海岸|棚田|宿場|古道|酒蔵|醸造|鉱山|炭鉱|運河|総本山|本山|大社/],
  [2, /神社|寺|宮$|社$|院$|教会|仏閣|公園|川$|橋|展望/],
  [1, /駅$/],
];
const EXCLUDE = /学校|大学|高校|中学|小学|道路|国道|県道|町丁|大字|字$|集落|地区|地名|インターチェンジ|ジャンクション|パーキング|サービスエリア|病院|郵便局|図書館|企業|会社|消防|役場|役所|警察|バス|旅客運送|ショッピング|店|銀行|廃駅|かつての|港湾|発電|変電|刑務所|裁判所|駐屯|基地|選挙区|団体|クラブ|チーム|放送|鉄道路線|路線|トンネル/;
const tierOf = (cls) => {
  let best = 0, label = null;
  const names = cls.map((q) => labels[q]?.ja).filter(Boolean);
  if (!names.length || names.some((n) => EXCLUDE.test(n))) return { tier: 0 };
  for (const n of names) for (const [t, re] of TIERS) if (re.test(n) && t > best) { best = t; label = cls[names.indexOf(n)]; }
  return { tier: best, cls: label };
};
const clsName = (q, lang) => (labels[q]?.[lang] ?? '').replace(/^日本の/, '');

// ---- candidate builders: each returns { score, fact } ----
const PLACE = new Set(['landmark', 'history', 'nature', 'festival', 'architecture', 'culture', 'food', 'craft', 'industry']);
function archived(code) {
  return (base[code] ?? []).filter((f) => f.priority > 0).map((f) => {
    let score;
    if (f.priority >= 3) score = 1000;
    else if (PLACE.has(f.category)) {
      const t = f.text.ja ?? '';
      score = 500 + (f.priority >= 2 ? 100 : 0) + (/世界遺産/.test(t) ? 80 : /国宝/.test(t) ? 60 : /特別/.test(t) ? 40 : 0) + Math.min(sl[f.qid] ?? 0, 60);
    } else if (f.category === 'people') score = 120 + Math.min(sl[f.qid] ?? 0, 60) / 10;
    else score = 100; // geography curiosity
    return { score, fact: f };
  });
}
function local(u) {
  const out = [];
  for (const e of Object.values(landmarks[u.code6] ?? {})) {
    const { tier, cls } = tierOf(e.cls);
    if (!tier) continue;
    const cj = clsName(cls, 'ja'), ce = clsName(cls, 'en');
    out.push({
      score: tier * 100 + Math.min(e.sl, 40),
      fact: {
        id: `${u.code}-wd-${e.qid}`, category: tier === 1 ? 'landmark' : /神社|寺|宮|社|院|城|古墳|遺跡|史跡/.test(cj) ? 'history' : /山|岳|島|滝|湖|沼|湿原|渓谷|峡谷|岬|洞|高原|海岸|川/.test(cj) ? 'nature' : 'landmark', priority: 2,
        title: { ja: e.ja, en: e.en },
        text: { ja: `${u.fullName}には${e.ja}${cj ? `（${cj}）` : ''}があります。`, en: `${u.en ?? u.fullName} is home to ${e.en ?? e.ja}${ce ? ` (${ce})` : ''}.` },
        source: { name: 'Wikidata', url: `https://www.wikidata.org/wiki/${e.qid}` }, verification: 'wikidata', qid: e.qid,
      },
    });
  }
  return out;
}
const LODGING = /宿泊|ホテル|旅館|案内板|看板|ガイド|施設案内|トイレ/;
function tourism(u) {
  return (jta[u.code] ?? []).filter((e) => e.titleJa && !LODGING.test(`${e.genre ?? ''}${e.titleJa}`)).slice(0, 1).map((e) => ({
    score: 250,
    fact: {
      id: `${u.code}-jta-${e.id}`, category: 'landmark', priority: 2,
      title: { ja: e.titleJa, en: e.titleEn || null },
      text: { ja: `${u.fullName}の見どころとして「${e.titleJa}」が観光庁の多言語解説文データベースで紹介されています。`, en: `“${e.titleEn || e.titleJa}” is featured as a sight of ${u.en ?? u.fullName} in the Japan Tourism Agency's multilingual database.` },
      source: { name: '観光庁 地域観光資源の多言語解説文データベース', url: `https://www.mlit.go.jp/tagengo-db/${e.id}.html` }, verification: 'imported',
    },
  }));
}
// own-words summaries of tourism-agency texts (scripts/rewrite-jta.mjs) beat templated landmark sentences
const rewrites = read(path.join(ROOT, 'data/rewrites/jta.json'));
const rewritten = (u) => (rewrites[u.code] ?? []).map((f) => ({ score: 900, fact: f }));
const candidates = (u) => [...rewritten(u), ...archived(u.code), ...local(u), ...tourism(u)];
const best = (list) => list.sort((a, b) => b.score - a.score)[0] ?? null;

// ---- pick ----
const out = {};
const stat = { rewritten: 0, landmark: 0, local: 0, tourism: 0, people: 0, geography: 0, none: 0 };
const kindOf = (c) => (c.score === 900 ? 'rewritten' : c.fact.id.includes('-wd-') ? 'local' : c.fact.id.includes('-jta-') ? 'tourism' : c.fact.category === 'people' ? 'people' : c.fact.category === 'geography' || c.fact.category === 'record' ? 'geography' : 'landmark');
const none = [];
for (const u of units.filter((x) => x.kind !== 'unassigned')) {
  let c = best(candidates(u));
  if (u.children) {
    // designated city: its own best, or the best of any ward (labelled with the ward)
    for (const w of u.children.map((k) => byCode.get(k)).filter(Boolean)) {
      const b = best(candidates(w));
      if (b && (!c || b.score > c.score)) c = { score: b.score, fact: { ...b.fact, id: `${u.code}-via-${b.fact.id}`, ward: w.code, text: { ja: `【${w.name}】${b.fact.text.ja}`, en: b.fact.text.en && `[${w.en ?? w.name}] ${b.fact.text.en}` } } };
    }
  }
  if (!c) { stat.none++; none.push(u.fullName); continue; }
  stat[kindOf(c)]++;
  out[u.code] = [{ ...c.fact, priority: Math.max(c.fact.priority, 2) }];
}
fs.writeFileSync(path.join(ROOT, 'data/facts/landmarks.json'), JSON.stringify(out, null, 1) + '\n');
console.log('one fact per municipality:', stat);
if (none.length) console.log('no fact:', none.join(' '));
