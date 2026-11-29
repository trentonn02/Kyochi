// Build the fun-fact database (public/data/facts.json) — every fact is pre-rendered in Japanese and English
// and carries: unit code (key), title, text, category, source name + URL, verification status, period.
//
// Inputs, in priority order (nothing is invented; every fact is traceable to its source):
//   1. data/curated/*.json + data/facts-curated.json — hand-written facts in our own words, each checked
//      against a cited source (mostly the JTA Sightseeing Database entry it is based on). → "curated"
//   2. Wikidata sites (scripts/fetch-wikidata-sites.mjs) — designated cultural properties, World Heritage,
//      special natural monuments, preservation districts, festivals, notable landmarks. Cites the official
//      文化庁 database record when Wikidata links one and scripts/verify-facts.mjs confirmed it. → "official"/"wikidata"
//   3. Wikidata people born there (scripts/fetch-wikidata.mjs). → "wikidata"
//   4. N03 geometry — only distinctive geography (largest/smallest in prefecture, island municipality,
//      many islands). Plain statistics (area, 郡, neighbours) are kept as tier "basic": shown only when a
//      place has no other fact. Population and twin towns are no longer used as fun facts.
//
//   node scripts/build-facts.mjs
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const OUT = path.join(ROOT, 'public/data');
const WD = path.join(ROOT, 'data/raw/wikidata');
const readJson = (p, d = {}) => (fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8').replace(/^﻿/, '')) : d);
const db = readJson(path.join(OUT, 'units.json'));
const entities = readJson(path.join(WD, 'entities.json'));
const people = readJson(path.join(WD, 'people.json'));
const sites = readJson(path.join(WD, 'sites.json'));
const labels = readJson(path.join(WD, 'labels.json'));
const whs = readJson(path.join(WD, 'whs.json')); // QIDs of World Heritage Sites / UNESCO ICH elements
const checks = readJson(path.join(ROOT, 'data/work/official-checks.json')); // from verify-facts.mjs
const exclusions = readJson(path.join(ROOT, 'data/facts-exclusions.json'), { qids: [] });
const curatedChecks = readJson(path.join(ROOT, 'data/work/curated-checks.json'));
const skippedCurated = [];
// official 種別 / 特別区分 → our designation kind (the official record wins over Wikidata)
const officialKind = (chk) => {
  const t = `${chk.type1} ${chk.special}`;
  if (/特別史跡/.test(t)) return 'specialHistoric';
  if (/特別名勝/.test(t)) return 'specialScenic';
  if (/特別天然記念物/.test(t)) return 'specialNatural';
  if (/国宝/.test(chk.special)) return 'nationalTreasure'; // 種別１ reads 「国宝・重要文化財（建造物）」 for both
  if (/重要伝統的建造物群保存地区/.test(t)) return 'preservationDistrict';
  if (/重要文化的景観/.test(t)) return 'culturalLandscape';
  if (/^史跡/.test(chk.type1)) return 'historic';
  if (/^名勝/.test(chk.type1)) return 'scenic';
  if (/^天然記念物/.test(chk.type1)) return 'natural';
  if (/重要文化財/.test(t)) return 'importantCultural';
  return null;
};
const officialYear = (chk) => (chk.specialDate || chk.date || '').match(/^(\d{4})/)?.[1] ?? null;

const byCode = new Map(db.units.map((u) => [u.code, u]));
const byCode6 = new Map(db.units.filter((u) => u.code6).map((u) => [u.code6, u]));
const prefOf = new Map(db.prefectures.map((p) => [p.code, p]));
const L = (q) => labels[q] ?? {};
const num = (n, lang) => n.toLocaleString(lang === 'ja' ? 'ja-JP' : 'en-US');
const art = (s) => (/^[aeiou]/i.test(s) ? 'an ' + s : 'a ' + s);

const N03 = { name: '国土数値情報 行政区域データ N03 (国土交通省)', url: 'https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-N03-2026.html' };
const wdSrc = (qid) => ({ name: 'Wikidata', url: `https://www.wikidata.org/wiki/${qid}` });
const kuniSrc = (id) => ({ name: '文化庁 国指定文化財等データベース', url: `https://kunishitei.bunka.go.jp/heritage/detail/${id}` });
const bunkaSrc = (id) => ({ name: '文化遺産オンライン', url: `https://bunka.nii.ac.jp/heritages/detail/${id}` });

// ---------------- designations ----------------
const H = {
  worldHeritage: ['Q43113623', 'Q9259'],
  nationalTreasure: ['Q1139795'],
  specialHistoric: ['Q26764449'],
  specialScenic: ['Q94987823'],
  specialNatural: ['Q96207459'],
  preservationDistrict: ['Q850649'],
  ramsar: ['Q19683138'],
  culturalLandscape: ['Q64576748'],
  japanHeritage: ['Q18382798'],
  historic: ['Q30834580', 'Q123130241'],
  scenic: ['Q11414752'],
  natural: ['Q122904442', 'Q23790'],
  importantCultural: ['Q1188622'],
};
const RANK = { worldHeritage: 100, nationalTreasure: 80, specialHistoric: 76, specialNatural: 74, specialScenic: 74, preservationDistrict: 72, ramsar: 66, culturalLandscape: 60, japanHeritage: 55, historic: 46, natural: 46, scenic: 46, importantCultural: 36, festival: 40, notable: 20 };
const NATIONAL = new Set(['nationalTreasure', 'specialHistoric', 'specialScenic', 'specialNatural', 'preservationDistrict', 'culturalLandscape', 'historic', 'scenic', 'natural', 'importantCultural']);
const kindOf = (it) => {
  for (const [k, qs] of Object.entries(H)) if (it.heritage.some((h) => qs.includes(h))) return k;
  return null;
};

// ---------------- classes ----------------
const clsEn = (it) => it.cls.map((q) => L(q).en ?? '').join(' | ').toLowerCase();
const FESTIVAL = /\b(festival|matsuri|float festival|fire festival|dance festival|bon dance|annual event|ritual|parade)\b/;
const OK = /\b(temple|shrine|castle|mountain|volcano|stratovolcano|lake|park|garden|museum|waterfall|island|peninsula|onsen|hot spring|bridge|tower|archaeological|kofun|tumulus|ruins|cape|gorge|valley|river|bay|beach|marsh|wetland|plateau|dam|cave|pagoda|palace|lighthouse|zoo|aquarium|observatory|historic site|caldera|crater|cliff|strait|lagoon|dune|forest|tree|stadium|festival|garden|mausoleum|church|cathedral|theatre|theater|rock formation|canyon|spring|sand|national park|quasi-national park|geopark|ski resort|townscape|historic district|post town)\b/;
const BAD = /\b(station|school|university|college|company|business|hospital|road|route|railway|line|district|neighborhood|ward|village|town|city|settlement|electoral|government|office|street|interchange|junction|bus|airport|port|ferry|stop|hotel|store|shopping|restaurant|building complex|organization|club|team|event venue|power station|plant|factory|expressway|tunnel)\b/;
const MOVABLE = /\b(painting|manuscript|scroll|handscroll|hanging scroll|emakimono|sword|tachi|katana|book|document|tekagami|calligraph|sculpture|statue|ceramic|artwork|work of art|mirror|armou?r|sutra|letter|diary|textile|lacquerware|map|print|folding screen|byōbu|tea bowl|bell|helmet|seal)\b/;
const categoryOf = (kind, c) => {
  if (kind === 'festival' || FESTIVAL.test(c)) return 'festival';
  if (['specialNatural', 'natural', 'ramsar', 'specialScenic', 'scenic'].includes(kind) || /\b(mountain|volcano|lake|waterfall|island|gorge|valley|river|cape|beach|bay|marsh|wetland|forest|tree|cave|onsen|hot spring|plateau|caldera|crater|cliff|dune|lagoon|canyon|spring|national park|geopark|rock formation)\b/.test(c)) return 'nature';
  if (['specialHistoric', 'historic'].includes(kind) || /\b(castle|archaeological|kofun|tumulus|ruins|historic site|mausoleum|battlefield)\b/.test(c)) return 'history';
  if (kind === 'preservationDistrict' || /\b(temple|shrine|pagoda|church|cathedral|bridge|tower|palace|lighthouse|dam|house|building|townscape|post town)\b/.test(c)) return 'architecture';
  return 'landmark';
};
// readable class names: prefer the most specific/known class label
const CLS_PREF = /castle|temple|shrine|pagoda|kofun|tumulus|waterfall|lake|mountain|volcano|garden|museum|onsen|hot spring|bridge|gorge|cape|island|cave|church|lighthouse|ruins|archaeological site|festival|park/;
const pickCls = (it) => {
  const cs = it.cls.map((q) => L(q)).filter((l) => l.ja || l.en);
  return cs.find((l) => CLS_PREF.test((l.en ?? '').toLowerCase()) && l.ja) ?? cs.find((l) => l.ja && !BAD.test((l.en ?? '').toLowerCase())) ?? null;
};

// ---------------- text templates ----------------
function siteText(kind, it, extra = {}) {
  const ja = it.ja, en = it.en ?? it.ja;
  const cl = extra.cls;
  const cj = cl?.ja ? `（${cl.ja}）` : '';
  const ce = cl?.en ? `, ${art(cl.en)},` : '';
  const ofJa = extra.part?.ja ? `「${extra.part.ja}」` : '', ofEn = extra.part?.en ? ` “${extra.part.en}”` : '';
  switch (kind) {
    case 'worldHeritage':
      if (extra.isSite) return { ja: `${ja}はユネスコの世界遺産に登録されています。`, en: `${en} is inscribed as a UNESCO World Heritage Site.` };
      return { ja: `${ja}${cj}は、世界遺産${ofJa}の構成資産です。`, en: `${en}${ce} is a component of the UNESCO World Heritage Site${ofEn}.` };
    case 'nationalTreasureGroup': {
      const xs = extra.items.slice(0, 3);
      return { ja: `${ja}には国宝に指定されたものが${extra.items.length}件あります（${xs.map((x) => x.ja).join('、')}${extra.items.length > 3 ? 'など' : ''}）。`, en: `${en} holds ${extra.items.length} designated National Treasures of Japan, including ${xs.map((x) => x.en ?? x.ja).join(', ')}.` };
    }
    case 'nationalTreasure': return { ja: `${ja}${cj}は国宝に指定されています。`, en: `${en}${ce} is designated a National Treasure of Japan.` };
    case 'specialHistoric': return { ja: `${ja}は国の特別史跡です。特別史跡は史跡の中でも特に学術上の価値が高いものだけが指定されます。`, en: `${en} is a Special Historic Site — the top tier of Japan's nationally protected historic sites.` };
    case 'specialScenic': return { ja: `${ja}は国の特別名勝に指定されています。`, en: `${en} is a Special Place of Scenic Beauty, the highest rank of Japan's protected scenic places.` };
    case 'specialNatural': return { ja: `${ja}は国の特別天然記念物です。`, en: `${en} is a Special Natural Monument of Japan, the highest rank of natural heritage protection.` };
    case 'preservationDistrict': return { ja: `${ja}は国の重要伝統的建造物群保存地区に選定され、歴史的な町並みが保存されています。`, en: `${en} is a nationally designated Important Preservation District for Groups of Traditional Buildings, protecting its historic streetscape.` };
    case 'culturalLandscape': return { ja: `${ja}は国の重要文化的景観に選定されています。`, en: `${en} is designated an Important Cultural Landscape of Japan.` };
    case 'ramsar': return { ja: `${ja}はラムサール条約の登録湿地です。`, en: `${en} is a wetland of international importance listed under the Ramsar Convention.` };
    case 'japanHeritage': return { ja: `${ja}は文化庁の日本遺産に認定されています。`, en: `${en} is recognised as Japan Heritage by the Agency for Cultural Affairs.` };
    case 'historic': return { ja: `${ja}${cj}は国の史跡に指定されています。`, en: `${en}${ce} is a nationally designated Historic Site.` };
    case 'scenic': return { ja: `${ja}は国の名勝に指定されています。`, en: `${en} is a nationally designated Place of Scenic Beauty.` };
    case 'natural': return { ja: `${ja}は国の天然記念物に指定されています。`, en: `${en} is a nationally designated Natural Monument.` };
    case 'importantCultural': return { ja: `${ja}${cj}は国の重要文化財です。`, en: `${en}${ce} is an Important Cultural Property of Japan.` };
    case 'festival': return { ja: `${ja}が行われます。${extra.ich ? 'ユネスコ無形文化遺産にも登録されています。' : ''}`, en: `${en} is held here.${extra.ich ? ' It is inscribed on UNESCO’s Intangible Cultural Heritage list.' : ''}` };
    default: return { ja: `${ja}${cj}があります。`, en: `Home to ${en}${cl?.en ? ` (${cl.en})` : ''}.` };
  }
}

// ---------------- assemble ----------------
const facts = {};
const order = {};
const counts = {};
const add = (code, f) => {
  const list = (facts[code] ??= []);
  if (f.qid && list.some((x) => x.qid === f.qid && x.type === f.type)) return;
  list.push({ id: `${code}-${f.type}-${f.key ?? list.length}`, tier: 'rich', ...f, key: undefined });
};

const curatedFiles = [path.join(ROOT, 'data/facts-curated.json'), ...(fs.existsSync(path.join(ROOT, 'data/curated')) ? fs.readdirSync(path.join(ROOT, 'data/curated')).filter((f) => f.endsWith('.json')).map((f) => path.join(ROOT, 'data/curated', f)) : [])];
const curated = {};
for (const p of curatedFiles) for (const [code, list] of Object.entries(readJson(p))) if (!code.startsWith('_')) (curated[code] ??= []).push(...list);

const units = db.units.filter((u) => u.kind !== 'unassigned');
const muniLevel = (u) => u.kind !== 'city-ward';

for (const u of units) {
  const code = u.code;
  // ---- 1. curated ----
  for (const [i, c] of (curated[code] ?? []).entries()) {
    if (!c.ja || !c.sourceUrl) continue;
    const chk = curatedChecks[c.id];
    if (!chk?.ok || !c.verified) { skippedCurated.push(c.id ?? `${code}#${i}`); continue; } // only checked facts ship
    add(code, {
      type: 'text', key: c.id ?? `c${i}`, category: c.category, title: c.title ?? null, period: c.period ?? null,
      text: { ja: c.ja, en: c.en ?? null }, source: { name: c.sourceName, url: c.sourceUrl }, more: c.more ?? undefined,
      verification: 'curated', curatedKeys: [...(c.covers ?? []), c.about].filter(Boolean),
    });
  }
  const coveredByCurated = new Set((facts[code] ?? []).flatMap((f) => f.curatedKeys ?? []));

  // ---- 2. sites ----
  const items = Object.values(u.code6 ? sites[u.code6] ?? {} : {}).filter((it) => !exclusions.qids.includes(it.qid) && it.ja && !/^Q\d+$/.test(it.ja));
  const inUnit = new Map(items.map((it) => [it.qid, it]));
  const cands = [];
  const ntChildren = new Map();
  for (const it of items) {
    const c = clsEn(it);
    let kind = kindOf(it);
    if (!kind && FESTIVAL.test(c) && it.sl >= 3) kind = 'festival';
    if (!kind && !(OK.test(c) && !BAD.test(c) && it.sl >= 6)) continue;
    if (kind === 'importantCultural' && BAD.test(c) && !/temple|shrine|castle|bridge/.test(c)) continue;
    // movable objects (scrolls, swords, paintings…) are held by museums/temples — not landmarks of the place
    if (MOVABLE.test(c) && !/temple|shrine|castle|building|hall|pagoda|gate/.test(c)) continue;
    if (kind && kind !== 'festival' && !it.coord) continue;
    // members of a bigger item in the same unit (e.g. a hall of a temple) are folded into their parent
    const parent = it.part.find((p) => inUnit.has(p));
    if (parent) {
      if (kind === 'nationalTreasure') (ntChildren.get(parent) ?? ntChildren.set(parent, []).get(parent)).push(it);
      if (kind !== 'worldHeritage') continue;
    }
    cands.push({ it, kind: kind ?? 'notable', c });
  }
  for (const [p, kids] of ntChildren) if (kids.length >= 2) cands.push({ it: inUnit.get(p), kind: 'nationalTreasureGroup', kids, c: clsEn(inUnit.get(p)) });
    else if (kids.length === 1) cands.push({ it: kids[0], kind: 'nationalTreasure', c: clsEn(kids[0]) });
  const score = (x) => (RANK[x.kind] ?? RANK[x.kind.replace('Group', '')] ?? 20) + (x.kind === 'nationalTreasureGroup' ? 6 + x.kids.length : 0) + Math.log2(1 + x.it.sl) * 4;
  cands.sort((a, b) => score(b) - score(a));
  const perCat = {};
  const perKind = {};
  const taken = new Set();
  let nSites = 0;
  for (const x of cands) {
    if (nSites >= 10) break;
    const key = x.it.qid + (x.kind === 'nationalTreasureGroup' ? 'g' : '');
    if (taken.has(key) || coveredByCurated.has(x.it.qid)) continue;
    const cat = categoryOf(x.kind.replace('Group', ''), x.c);
    if ((perCat[cat] ?? 0) >= 4) continue;
    // variety: plain "home to X" facts and repeats of one designation are capped per unit
    const kcap = { notable: 3, ramsar: 1, japanHeritage: 1, culturalLandscape: 1, importantCultural: 3, historic: 3, worldHeritage: 3, nationalTreasure: 3 }[x.kind] ?? 2;
    if ((perKind[x.kind] ?? 0) >= kcap) continue;
    if (x.kind === 'ramsar' && /national park/.test(x.c)) continue; // the park is not itself the listed wetland
    perKind[x.kind] = (perKind[x.kind] ?? 0) + 1;
    // the official record decides the designation (and gives its date)
    const chk0 = x.it.kuni ? checks[x.it.kuni] : null;
    if (chk0?.ok && chk0.units?.includes(u.code) && x.kind !== 'worldHeritage' && x.kind !== 'nationalTreasureGroup') x.kind = officialKind(chk0) ?? x.kind;
    const whPart = x.kind === 'worldHeritage' ? x.it.part.map((q) => ({ q, ...L(q) })).find((l) => whs.wh?.includes(l.q)) ?? null : null;
    const ich = x.kind === 'festival' && whs.ichItems?.includes(x.it.qid);
    const text = siteText(x.kind, x.it, { cls: pickCls(x.it), part: whPart, items: x.kids, ich, isSite: x.it.heritage.includes('Q9259') || whs.wh?.includes(x.it.qid) });
    text.en = text.en.charAt(0).toUpperCase() + text.en.slice(1);
    // source: the official record when Wikidata links one AND verify-facts.mjs confirmed name + location
    const chk = x.it.kuni ? checks[x.it.kuni] : null;
    const officialOk = chk?.ok && chk.units?.includes(u.code);
    let source = wdSrc(x.it.qid), verification = 'wikidata';
    const more = [];
    if (x.it.kuni && NATIONAL.has(x.kind.replace('Group', ''))) {
      if (officialOk) { source = kuniSrc(x.it.kuni); verification = 'official'; more.push(wdSrc(x.it.qid)); }
      else more.push(kuniSrc(x.it.kuni));
    }
    if (x.it.bunka) more.push(bunkaSrc(x.it.bunka));
    if (chk && chk.ok === false && chk.official?.length && !chk.unresolved) continue; // the official record places it elsewhere — drop
    const built = x.it.inc && /castle|temple|shrine|bridge|tower|pagoda|lighthouse|dam|building|church/.test(x.c) ? x.it.inc.slice(0, 4).replace(/^0+/, '') : null;
    const desig = officialOk ? officialYear(chk) : null;
    add(u.code, {
      type: 'site', key: key, qid: x.it.qid, category: cat, title: { ja: x.it.ja, en: x.it.en },
      period: desig ? { ja: `${desig}年指定`, en: `designated ${desig}` } : built ? { ja: `${built}年`, en: built } : null,
      text, source, more: more.length ? more : undefined, verification, designation: x.kind,
    });
    taken.add(key);
    perCat[cat] = (perCat[cat] ?? 0) + 1;
    nSites++;
  }

  // ---- 3. people ----
  const ppl = u.code6 ? Object.values(people[u.code6] ?? {}) : [];
  for (const p of ppl.sort((a, b) => b.sl - a.sl).slice(0, 3)) {
    const occ = p.occ.filter((o) => !/aristocrat|royal|noble|貴族|貴種|皇族/.test(`${o.en} ${o.ja}`)).slice(0, 2);
    const occJa = occ.map((o) => o.ja).join('・'), occEn = occ.map((o) => o.en).filter(Boolean).join(', ');
    const y = p.birth && Number(p.birth.slice(0, 4)) > 0 ? Number(p.birth.slice(0, 4)) : null;
    add(code, {
      type: 'born', key: p.qid, qid: p.qid, category: 'people', title: { ja: p.ja, en: p.en },
      text: { ja: `${p.ja}${occJa || y ? `（${[occJa, y ? `${y}年生まれ` : ''].filter(Boolean).join('、')}）` : ''}の出生地です。`, en: `Birthplace of ${p.en ?? p.ja}${occEn || y ? ` (${[occEn, y ? `b. ${y}` : ''].filter(Boolean).join(', ')})` : ''}.` },
      source: wdSrc(p.qid), verification: 'wikidata',
    });
  }

  // ---- 4. geography ----
  const pref = prefOf.get(u.pref);
  const en = u.en ?? u.fullName;
  if (muniLevel(u) && !u.northern) {
    const ranked = units.filter((x) => x.pref === u.pref && muniLevel(x) && !x.northern).sort((a, b) => b.areaKm2 - a.areaKm2);
    const rank = ranked.findIndex((x) => x.code === code) + 1, of = ranked.length;
    if (rank === 1 || rank === of)
      add(code, { type: 'area', key: 'rank', category: 'record', text: { ja: `${pref.name}の${of}市町村の中で${rank === 1 ? '最も広い' : '最も狭い'}自治体です（約${num(u.areaKm2, 'ja')} km²）。`, en: `${en} is the ${rank === 1 ? 'largest' : 'smallest'} of the ${of} municipalities of ${pref.en} Prefecture by area (about ${num(u.areaKm2, 'en')} km²).` }, source: N03, verification: 'dataset' });
    else add(code, { type: 'area', key: 'area', tier: 'basic', category: 'geography', text: { ja: `面積は約${num(u.areaKm2, 'ja')} km²で、${pref.name}の${of}市町村中${rank}番目の広さです。`, en: `${en} covers about ${num(u.areaKm2, 'en')} km², ranking ${rank} of ${of} in ${pref.en} Prefecture.` }, source: N03, verification: 'dataset' });
  }
  if (!u.aggregate && !u.northern && !u.neighbors?.length)
    add(code, { type: 'noLandNeighbors', key: 'island', category: 'geography', text: { ja: `他のどの市区町村とも陸地で接していない、海に囲まれた自治体です。`, en: `${en} shares no land border with any other municipality — it is entirely surrounded by sea.` }, source: N03, verification: 'dataset' });
  if (!u.aggregate && u.parts >= 20)
    add(code, { type: 'parts', key: 'parts', category: 'geography', text: { ja: `区域は${num(u.parts, 'ja')}もの離れた陸地（島や岩礁を含む）から成ります。`, en: `Its territory is split into ${num(u.parts, 'en')} separate pieces of land, counting islands and rocks.` }, source: N03, verification: 'dataset' });
  const e = u.code6 ? entities[u.code6] : null;
  if (e && !e.conflict && e.highest?.ja && e.highest.elev >= 1000)
    add(code, { type: 'highest', key: 'hp', qid: e.highest.qid, category: 'geography', title: { ja: e.highest.ja, en: e.highest.en }, text: { ja: `域内の最高地点は${e.highest.ja}（標高${num(Math.round(e.highest.elev), 'ja')} m）です。`, en: `Its highest point is ${e.highest.en ?? e.highest.ja}, at ${num(Math.round(e.highest.elev), 'en')} m.` }, source: wdSrc(e.highest.qid), verification: 'wikidata' });
  if (u.gun) {
    const sib = units.filter((x) => x.gun === u.gun && x.pref === u.pref && x.code !== code);
    add(code, { type: 'gun', key: 'gun', tier: 'basic', category: 'geography', text: { ja: `${u.gun}に属しています${sib.length ? `（同じ郡：${sib.slice(0, 5).map((x) => x.name).join('、')}${sib.length > 5 ? ` ほか${sib.length - 5}` : ''}）` : '（郡内で唯一の町村）'}。`, en: `It belongs to ${u.gun} district${sib.length ? `, together with ${sib.slice(0, 5).map((x) => x.en ?? x.name).join(', ')}${sib.length > 5 ? ` and ${sib.length - 5} more` : ''}` : ', as its only town or village'}.` }, source: N03, verification: 'dataset' });
  }
  if (u.neighbors?.length) {
    const ns = u.neighbors.map((c) => byCode.get(c)).filter(Boolean);
    add(code, { type: 'neighbors', key: 'nb', tier: 'basic', category: 'geography', text: { ja: `陸地で接しているのは ${ns.slice(0, 6).map((x) => x.fullName).join('、')}${ns.length > 6 ? ` ほか${ns.length - 6}` : ''} です。`, en: `It shares land borders with ${ns.slice(0, 6).map((x) => x.en ?? x.fullName).join(', ')}${ns.length > 6 ? ` and ${ns.length - 6} more` : ''}.` }, source: N03, verification: 'dataset' });
  }

  // study order (larger population first) — not a fun fact any more, only used by the planner
  if (e && !e.conflict) {
    const d = Object.keys(e.pops ?? {}).filter((x) => x !== 'undated').sort().pop();
    if (d) order[code] = e.pops[d];
  }
}

// ---- designated cities: also draw on their wards' facts (rendered "in <ward>") ----
for (const u of units.filter((x) => x.children)) {
  const own = facts[u.code] ?? [];
  const seen = new Set(own.map((f) => f.qid).filter(Boolean));
  const fromWards = u.children.flatMap((c) => (facts[c] ?? []).filter((f) => f.tier !== 'basic' && ['site', 'text'].includes(f.type)).map((f) => ({ f, ward: byCode.get(c) })));
  fromWards.sort((a, b) => (b.f.designation === 'worldHeritage') - (a.f.designation === 'worldHeritage') || (b.f.type === 'text') - (a.f.type === 'text'));
  let n = 0;
  for (const { f, ward } of fromWards) {
    if (n >= 12) break;
    if (f.qid && seen.has(f.qid)) continue;
    seen.add(f.qid);
    own.push({ ...f, id: `${u.code}-via-${f.id}`, ward: ward.code, text: { ja: `【${ward.name}】${f.text.ja}`, en: f.text.en ? `[${ward.en ?? ward.name}] ${f.text.en}` : null } });
    n++;
  }
  facts[u.code] = own;
}

// ---- finalise ----
for (const list of Object.values(facts)) for (const f of list) { delete f.curatedKeys; delete f.key; if (!f.title) delete f.title; if (!f.period) delete f.period; if (!f.more) delete f.more; }
for (const list of Object.values(facts)) for (const f of list) { counts[f.verification] = (counts[f.verification] ?? 0) + 1; }
fs.writeFileSync(path.join(OUT, 'facts.json'), JSON.stringify({ meta: { builtAt: new Date().toISOString(), schema: 2, counts }, facts }));
fs.writeFileSync(path.join(OUT, 'order.json'), JSON.stringify(order));

// reviewable flat catalogue (not shipped): one row per fact
const esc = (s) => (s == null ? '' : /[",\n]/.test(String(s)) ? `"${String(s).replace(/"/g, '""')}"` : String(s));
const rows = [['code', 'code6', 'municipality', 'id', 'type', 'tier', 'category', 'title_ja', 'title_en', 'text_ja', 'text_en', 'period', 'source_name', 'source_url', 'verification']];
for (const [code, list] of Object.entries(facts)) for (const f of list) { const u = byCode.get(code); rows.push([code, u.code6, u.fullName, f.id, f.type, f.tier, f.category, f.title?.ja, f.title?.en, f.text.ja, f.text.en, f.period?.ja ?? f.period, f.source.name, f.source.url, f.verification]); }
fs.mkdirSync(path.join(ROOT, 'data/work'), { recursive: true });
fs.writeFileSync(path.join(ROOT, 'data/work/facts-catalog.csv'), '﻿' + rows.map((r) => r.map(esc).join(',')).join('\n'));
console.log('facts', counts, 'units', Object.keys(facts).length);
