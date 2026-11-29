// Resolve a Japanese address / 所在地 string to Kyouchi unit codes, using the official unit list.
// Longest match wins (京都市東山区 before 京都市). Towns/villages may be written with or without their 郡.
// A designated-city address without a ward resolves to the city itself.
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '../..');
const db = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/data/units.json'), 'utf8'));
export const units = db.units.filter((u) => u.kind !== 'unassigned');
export const byCode = new Map(units.map((u) => [u.code, u]));
export const prefName = Object.fromEntries(db.prefectures.map((p) => [p.code, p.name]));
const byPref = {};
for (const u of units) (byPref[u.pref] ??= []).push(u);
const keys = (u) => (u.kind === 'city-ward' ? [u.fullName] : u.gun ? [u.gun + u.name, u.name] : [u.fullName]);

/** Resolve one address. `prefHint` (2-digit code) is used when the address omits the prefecture. */
export function resolveAddress(addr, prefHint = null) {
  if (!addr) return null;
  const a = addr.replace(/[\s　]/g, '');
  let pc = Object.keys(prefName).find((c) => a.startsWith(prefName[c]));
  let rest = pc ? a.slice(prefName[pc].length) : a;
  if (!pc) pc = prefHint;
  if (!pc) return null;
  let best = null, bestLen = 0;
  for (const u of byPref[pc]) for (const k of keys(u)) if (rest.startsWith(k) && k.length > bestLen) { best = u; bestLen = k.length; }
  return best?.code ?? null;
}

/**
 * Resolve a list such as 「奈良市・天理市」, 「京都市東山区、左京区」 or 「○○博物館 埼玉県さいたま市大宮区…」;
 * returns every unit found. `prefHint` may be one code or several (records spanning prefectures).
 */
export function resolveMany(text, prefHint = null) {
  if (!text) return [];
  const hints = [prefHint].flat().filter(Boolean);
  const out = new Set();
  let lastCity = null;
  for (const part of text.split(/[、,，・／/]|及び|及|ほか|附/)) {
    const p0 = part.replace(/[\s　]/g, '');
    if (!p0) continue;
    // a facility name may precede the address (「埼玉県立○○博物館 埼玉県さいたま市…」): try the text from
    // every prefecture-name occurrence as well as from the start
    const starts = [0];
    for (const n of Object.values(prefName)) for (let i = p0.indexOf(n); i >= 0; i = p0.indexOf(n, i + 1)) starts.push(i);
    let c = null, p = p0;
    for (const s of [...new Set(starts)].sort((a, b) => a - b)) {
      for (const h of hints.length ? hints : [null]) if ((c = resolveAddress(p0.slice(s), h))) break;
      if (c) { p = p0.slice(s); break; }
    }
    // 「京都市東山区、左京区」: a bare ward name after a designated city
    if (!c && lastCity) for (const h of hints.length ? hints : [null]) if ((c = resolveAddress(lastCity + p, h))) break;
    if (c) {
      out.add(c);
      const u = byCode.get(c);
      if (u.parent) lastCity = byCode.get(u.parent).name;
      else if (u.kind === 'designated-city') lastCity = u.name;
    }
  }
  return [...out];
}
