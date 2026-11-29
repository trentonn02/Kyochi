// Read a spreadsheet into rows of strings: .csv / .tsv (UTF-8 or UTF-8 BOM) and .xlsx / .xlsm (no dependencies).
import fs from 'node:fs';
import zlib from 'node:zlib';

function unzip(buf) {
  const files = {};
  let eocd = buf.length - 22;
  while (eocd >= 0 && buf.readUInt32LE(eocd) !== 0x06054b50) eocd--;
  if (eocd < 0) throw new Error('not a zip/xlsx file');
  const n = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  for (let i = 0; i < n; i++) {
    const method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20);
    const nl = buf.readUInt16LE(p + 28), el = buf.readUInt16LE(p + 30), cl = buf.readUInt16LE(p + 32);
    const off = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nl);
    const lnl = buf.readUInt16LE(off + 26), lel = buf.readUInt16LE(off + 28);
    const data = buf.subarray(off + 30 + lnl + lel, off + 30 + lnl + lel + csize);
    files[name] = () => (method === 8 ? zlib.inflateRawSync(data) : data).toString('utf8');
    p += 46 + nl + el + cl;
  }
  return files;
}
const dec = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16))).replace(/&amp;/g, '&');
// cell text without phonetic (furigana) runs
const text = (xml) => [...xml.replace(/<rPh[\s\S]*?<\/rPh>/g, '').matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((x) => dec(x[1])).join('');

/** sheet: 1-based index or sheet name; default the first sheet */
function readXlsx(file, sheet = 1) {
  const z = unzip(fs.readFileSync(file));
  const ss = z['xl/sharedStrings.xml'] ? [...z['xl/sharedStrings.xml']().matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => text(m[1])) : [];
  const wb = z['xl/workbook.xml']();
  const rels = z['xl/_rels/workbook.xml.rels']();
  const sheets = [...wb.matchAll(/<sheet\b[^>]*?name="([^"]*)"[^>]*?r:id="([^"]*)"/g)].map((m) => ({ name: dec(m[1]), rid: m[2] }));
  const s = typeof sheet === 'number' || /^\d+$/.test(sheet) ? sheets[Number(sheet) - 1] : sheets.find((x) => x.name === sheet);
  if (!s) throw new Error(`sheet "${sheet}" not found; sheets: ${sheets.map((x) => x.name).join(', ')}`);
  const target = rels.match(new RegExp(`Id="${s.rid}"[^>]*Target="([^"]*)"|Target="([^"]*)"[^>]*Id="${s.rid}"`));
  const p = 'xl/' + (target[1] ?? target[2]).replace(/^\/?xl\//, '');
  const rows = [];
  for (const r of z[p]().matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)) {
    const row = [];
    for (const c of r[1].matchAll(/<c r="([A-Z]+)\d+"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const col = [...c[1]].reduce((a, ch) => a * 26 + ch.charCodeAt(0) - 64, 0) - 1;
      const body = c[3] || '';
      let val;
      if (/t="s"/.test(c[2])) val = ss[+(body.match(/<v>([\s\S]*?)<\/v>/)?.[1] ?? -1)] ?? '';
      else if (/t="inlineStr"/.test(c[2])) val = text(body);
      else val = dec(body.match(/<v>([\s\S]*?)<\/v>/)?.[1] ?? '');
      row[col] = val;
    }
    rows.push(Array.from(row, (v) => v ?? ''));
  }
  return rows;
}

function readDelimited(file) {
  const s = fs.readFileSync(file, 'utf8').replace(/^﻿/, '');
  const sep = file.endsWith('.tsv') || (!s.split('\n')[0].includes(',') && s.split('\n')[0].includes('\t')) ? '\t' : ',';
  const rows = [];
  let row = [], cell = '', q = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (q) {
      if (ch === '"' && s[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') q = false;
      else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === sep) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && s[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

export function readTable(file, sheet) {
  return /\.xls[xm]$/i.test(file) ? readXlsx(file, sheet) : readDelimited(file);
}
