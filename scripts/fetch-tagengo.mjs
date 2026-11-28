// Import the Japan Tourism Agency 地域観光資源の多言語解説文データベース (JTA Sightseeing Database).
//
// Licence (checked 2026-11): the texts belong to the JTA; reuse incl. commercial use is permitted under
// the 政府標準利用規約 (第2.0版) with a source citation per entry; the texts themselves should not be
// altered. Kyouchi therefore never ships the JTA text: facts are written in our own words, and each one
// cites the entry page it is based on (https://www.mlit.go.jp/tagengo-db/<ID>.html).
//
// Steps:
//   1. parse the bulk Excel (data/raw/tagengo/*.xlsm, downloaded from https://www.mlit.go.jp/tagengo-db/)
//      → data/raw/tagengo/entries.json  (id, FY, prefecture, council, titles, bodies)
//   2. fetch each entry page once for its 位置情報 (street address) → data/raw/tagengo/addresses.json
//      (polite: sequential, cached, resumable)
//   3. resolve the address to a Kyouchi unit code → written into entries.json as `unit`
//
//   node scripts/fetch-tagengo.mjs [--no-fetch]
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const ROOT = path.resolve(import.meta.dirname, '..');
const DIR = path.join(ROOT, 'data/raw/tagengo');
fs.mkdirSync(DIR, { recursive: true });
const UA = 'KyouchiGeographyBuild/1.0 (offline educational atlas; build script)';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- minimal zip reader ----------
function unzip(buf) {
  const files = {};
  let eocd = buf.length - 22;
  while (eocd >= 0 && buf.readUInt32LE(eocd) !== 0x06054b50) eocd--;
  const n = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  for (let i = 0; i < n; i++) {
    const method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20);
    const nl = buf.readUInt16LE(p + 28), el = buf.readUInt16LE(p + 30), cl = buf.readUInt16LE(p + 32);
    const off = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nl);
    const lnl = buf.readUInt16LE(off + 26), lel = buf.readUInt16LE(off + 28);
    const data = buf.subarray(off + 30 + lnl + lel, off + 30 + lnl + lel + csize);
    files[name] = () => (method === 8 ? zlib.inflateRawSync(data) : data);
    p += 46 + nl + el + cl;
  }
  return files;
}
const dec = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&amp;/g, '&');
function readSheet(xlsm, sheetPath) {
  const z = unzip(fs.readFileSync(xlsm));
  const ss = [];
  for (const m of z['xl/sharedStrings.xml']().toString('utf8').matchAll(/<si>([\s\S]*?)<\/si>/g)) {
    let t = '';
    // skip phonetic runs (<rPh>) — they hold furigana, not cell text
    for (const x of m[1].replace(/<rPh[\s\S]*?<\/rPh>/g, '').matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)) t += x[1];
    ss.push(dec(t));
  }
  const rows = [];
  for (const r of z[sheetPath]().toString('utf8').matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)) {
    const row = [];
    for (const c of r[1].matchAll(/<c r="([A-Z]+)\d+"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const col = [...c[1]].reduce((a, ch) => a * 26 + ch.charCodeAt(0) - 64, 0) - 1;
      const v = (c[3] || '').match(/<v>([\s\S]*?)<\/v>/);
      let val = v ? v[1] : '';
      if (/t="s"/.test(c[2])) val = ss[+val];
      row[col] = val;
    }
    rows.push(row);
  }
  return rows;
}

// ---------- 1. entries ----------
const xlsm = fs.readdirSync(DIR).find((f) => f.endsWith('.xlsm'));
if (!xlsm) throw new Error('Put the bulk Excel from https://www.mlit.go.jp/tagengo-db/ into data/raw/tagengo/');
const rows = readSheet(path.join(DIR, xlsm), 'xl/worksheets/sheet3.xml');
const head = rows[0];
if (!/通し番号/.test(head[0]) || !/日本語本文/.test(head[6])) throw new Error('unexpected sheet layout: ' + head.join(','));
// FY ranges → entry ID prefix. The ID is <era><year>-<serial within that FY>, e.g. serial 9054 = R6-00279.
const fyOf = (s) => {
  const t = s.replace(/[ァ-ヶー]+$/, '');
  if (/平成3[01]年/.test(t)) return 'H30'; // one stray row is labelled 平成31年 but numbered inside FY2018
  const m = t.match(/令和(\d)年/);
  return m ? 'R' + m[1] : null;
};
const entries = [];
for (const r of rows.slice(1)) {
  const serial = Number(r[0]);
  const fy = fyOf(r[1] ?? '');
  if (!serial || !fy) continue;
  entries.push({ serial, fy, pref: (r[2] ?? '').replace(/[ァ-ヶー]+$/, ''), council: r[3] ?? '', titleJa: r[4] ?? '', titleEn: r[5] ?? '', bodyJa: r[6] ?? '', bodyEn: r[7] ?? '' });
}
console.log('excel rows', entries.length);

// ---------- 2. crawl the entry pages ----------
// Web IDs are <era><year>-<5-digit number> but are NOT contiguous with the Excel serials (the web numbering has
// gaps), so every FY is crawled from 00001 until 40 consecutive misses, and pages are matched to Excel rows by
// their English heading + opening text.
const pagesPath = path.join(DIR, 'pages.json');
const pages = fs.existsSync(pagesPath) ? JSON.parse(fs.readFileSync(pagesPath, 'utf8')) : {};
const FYS = ['H30', 'R1', 'R2', 'R3', 'R4', 'R5', 'R6', 'R7'];
async function getPage(id) {
  for (let t = 0; t < 3; t++) {
    try {
      const r = await fetch(`https://www.mlit.go.jp/tagengo-db/${id}.html`, { headers: { 'User-Agent': UA } });
      if (r.status === 404) return null;
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const html = await r.text();
      const text = html.replace(/<script[\s\S]*?<\/script>/g, '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ');
      const title = (html.match(/<title>([^｜<]*)/) ?? [])[1]?.trim() ?? null;
      const address = ((text.match(/位置情報：\s*(.+?)\s+(?:English|PDF|Word|日本語|中文|한)/) ?? [])[1] ?? '').trim();
      const genre = ((text.match(/ジャンル：\s*(.+?)\s+媒体利用区分/) ?? [])[1] ?? '').trim();
      const council = ((text.match(/地域協議会名：\s*(.+?)\s+位置情報/) ?? [])[1] ?? '').trim();
      const enHead = ((text.match(/Word版ダウンロード（[^）]*）\s*(.{0,240})/) ?? [])[1] ?? '').trim();
      return { title, address, genre, council, enHead };
    } catch (err) {
      await sleep(3000 * (t + 1));
    }
  }
  return undefined; // network failure: retry next run
}
if (!process.argv.includes('--no-fetch')) {
  let k = 0;
  for (const fy of FYS) {
    let miss = 0;
    for (let n = 1; miss < 40; n++) {
      const id = `${fy}-${String(n).padStart(5, '0')}`;
      if (pages[id] === undefined) {
        const p = await getPage(id);
        if (p !== undefined) pages[id] = p;
        if (++k % 100 === 0) { fs.writeFileSync(pagesPath, JSON.stringify(pages)); console.log('pages', fy, n, Object.keys(pages).length); }
        await sleep(250);
      }
      miss = pages[id] ? 0 : miss + 1;
    }
  }
  fs.writeFileSync(pagesPath, JSON.stringify(pages));
}

// ---------- 3. match pages ↔ Excel rows, resolve addresses to units ----------
const { resolveAddress } = await import('./lib/resolve-unit.mjs');
const key = (s) => (s ?? '').normalize('NFKC').replace(/[^A-Za-z0-9]/g, '').toLowerCase();
const index = new Map();
for (const [id, p] of Object.entries(pages)) if (p?.enHead) {
  const k = key(p.enHead).slice(0, 60);
  (index.get(k) ?? index.set(k, []).get(k)).push(id);
}
const used = new Set();
let matched = 0, mapped = 0;
for (const e of entries) {
  const k = key(e.titleEn + ' ' + e.bodyEn).slice(0, 60);
  const hits = (index.get(k) ?? []).filter((id) => id.startsWith(e.fy + '-') && !used.has(id));
  const any = hits.length ? hits : (index.get(k) ?? []).filter((id) => !used.has(id));
  if (!any.length) continue;
  e.id = any[0];
  used.add(e.id);
  matched++;
  const p = pages[e.id];
  e.address = p.address || null;
  e.genre = p.genre || null;
  e.unit = resolveAddress(e.address);
  if (e.unit) mapped++;
}
const out = entries.filter((e) => e.id);
fs.writeFileSync(path.join(DIR, 'entries.json'), JSON.stringify(out));
console.log('pages', Object.values(pages).filter(Boolean).length, 'excel rows', entries.length, 'matched', matched, 'mapped to unit', mapped);