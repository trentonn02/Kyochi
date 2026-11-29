// Typed-answer checking for "location → name" questions once a unit is familiar.
//
// Accepted (exact after normalization): the official kanji name (with or without the 市/町/村/区 suffix; wards with or
// without their designated city), its official kana reading (hiragana or katakana, ー allowed), and romaji
// (Hepburn or Kunrei spellings, long vowels optional, "-shi"/" City" style suffixes optional), plus the English name.
//
// 「惜しい！」: the answer is exactly ONE kana away from an accepted reading (or one kanji away from the kanji name,
// or — for romaji typos that don't map to clean kana — at most two letters away from the romanized reading).
// Anything else is wrong. Similar-looking answers are never accepted as correct.
import type { Unit } from '../data/types';
import { toRomaji, longVowelMarks } from '../i18n/kana';

export type Verdict = 'correct' | 'close' | 'wrong';

// ---------- normalization ----------
const GLYPH_VARIANTS: Record<string, string> = { 檮: '梼', 﨑: '崎', 髙: '高', 邊: '辺', 邉: '辺', 澤: '沢', 濵: '浜', 濱: '浜', 嶋: '島', 冨: '富', 塚: '塚', 條: '条', 舘: '館', 渕: '淵' };

export function normKanji(s: string): string {
  return s
    .normalize('NFKC')
    .replace(/[\s・･·\-‐ー'’"、。,.]/g, '')
    .replace(/[ヶヵケ]/g, 'ケ')
    .replace(/./gu, (c) => GLYPH_VARIANTS[c] ?? c)
    .replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60)) // kana parts in any script / size
    .replace(/[ぁぃぅぇぉっゃゅょゎゕゖ]/g, (c) => LARGE[c]);
}

export function kataToHira(s: string): string {
  return s.replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));
}

/** Dashes/tildes typed in place of the long-vowel mark (ｰ is already ー after NFKC). */
const LONG_DASH = /[-‐‑‒–—―−－~～〜]/g;

/** Kana-only form: hiragana, no spaces/punctuation, ー kept (handled by comparing long-vowel variants). */
export function normKana(s: string): string {
  return kataToHira(s.normalize('NFKC').replace(LONG_DASH, 'ー')).replace(/[\s・･·、。'’"]/g, '');
}

const LARGE: Record<string, string> = { ぁ: 'あ', ぃ: 'い', ぅ: 'う', ぇ: 'え', ぉ: 'お', っ: 'つ', ゃ: 'や', ゅ: 'ゆ', ょ: 'よ', ゎ: 'わ', ゕ: 'か', ゖ: 'け' };
/** Small kana written full-size (しょう ≡ しよう): the official readings are not consistent about this. */
export function enlargeKana(h: string): string {
  return h.replace(/[ぁぃぅぇぉっゃゅょゎゕゖ]/g, (c) => LARGE[c]);
}
/** Loosest kana key: small ≡ full-size kana, and long vowels (ー / う / お / doubled) all collapse the way romaji does. */
export function looseKey(h: string): string {
  return canonRomaji(toRomaji(enlargeKana(h), false));
}

/** Canonical romaji: lower-case Hepburn, no diacritics/punctuation, long vowels collapsed. */
export function canonRomaji(s: string): string {
  let r = s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z]/g, '');
  r = r
    .replace(/sy/g, 'sh')
    .replace(/(?<!s)si/g, 'shi')
    .replace(/ty/g, 'ch')
    .replace(/(?<![cs])ti/g, 'chi')
    .replace(/(?<!t)tu/g, 'tsu')
    .replace(/(?<![sc])hu/g, 'fu')
    .replace(/zy|jy|dy/g, 'j')
    .replace(/zi|di/g, 'ji')
    .replace(/du/g, 'zu')
    .replace(/cch/g, 'tch')
    .replace(/m(?=[bpm])/g, 'n')
    .replace(/oh(?=[^aiueo]|$)/g, 'o')
    .replace(/ou/g, 'o')
    .replace(/([aiueo])\1/g, '$1');
  return r;
}

export function isRomaji(s: string): boolean {
  return /^[\sa-zA-ZÀ-ſ'’\-.]+$/.test(s.trim());
}
export function isKana(s: string): boolean {
  return /^[\s぀-ヿー・]+$/.test(s.normalize('NFKC').replace(LONG_DASH, 'ー').trim());
}

// ---------- romaji → kana (IME-like, for measuring "one kana off") ----------
const R2K: Record<string, string> = {};
{
  const base: [string, string][] = [
    ['a', 'あ'], ['i', 'い'], ['u', 'う'], ['e', 'え'], ['o', 'お'],
    ['ka', 'か'], ['ki', 'き'], ['ku', 'く'], ['ke', 'け'], ['ko', 'こ'], ['ga', 'が'], ['gi', 'ぎ'], ['gu', 'ぐ'], ['ge', 'げ'], ['go', 'ご'],
    ['sa', 'さ'], ['shi', 'し'], ['si', 'し'], ['su', 'す'], ['se', 'せ'], ['so', 'そ'], ['za', 'ざ'], ['ji', 'じ'], ['zi', 'じ'], ['zu', 'ず'], ['ze', 'ぜ'], ['zo', 'ぞ'],
    ['ta', 'た'], ['chi', 'ち'], ['ti', 'ち'], ['tsu', 'つ'], ['tu', 'つ'], ['te', 'て'], ['to', 'と'], ['da', 'だ'], ['di', 'ぢ'], ['du', 'づ'], ['de', 'で'], ['do', 'ど'],
    ['na', 'な'], ['ni', 'に'], ['nu', 'ぬ'], ['ne', 'ね'], ['no', 'の'],
    ['ha', 'は'], ['hi', 'ひ'], ['fu', 'ふ'], ['hu', 'ふ'], ['he', 'へ'], ['ho', 'ほ'], ['ba', 'ば'], ['bi', 'び'], ['bu', 'ぶ'], ['be', 'べ'], ['bo', 'ぼ'], ['pa', 'ぱ'], ['pi', 'ぴ'], ['pu', 'ぷ'], ['pe', 'ぺ'], ['po', 'ぽ'],
    ['ma', 'ま'], ['mi', 'み'], ['mu', 'む'], ['me', 'め'], ['mo', 'も'], ['ya', 'や'], ['yu', 'ゆ'], ['yo', 'よ'],
    ['ra', 'ら'], ['ri', 'り'], ['ru', 'る'], ['re', 'れ'], ['ro', 'ろ'], ['wa', 'わ'], ['wo', 'を'], ['vu', 'ゔ'],
  ];
  for (const [r, k] of base) R2K[r] = k;
  const yo: [string, string][] = [['k', 'き'], ['g', 'ぎ'], ['n', 'に'], ['h', 'ひ'], ['b', 'び'], ['p', 'ぴ'], ['m', 'み'], ['r', 'り']];
  for (const [c, k] of yo) for (const [v, s] of [['a', 'ゃ'], ['u', 'ゅ'], ['o', 'ょ']]) R2K[c + 'y' + v] = k + s;
  for (const [v, s] of [['a', 'ゃ'], ['u', 'ゅ'], ['o', 'ょ']]) {
    R2K['sh' + v] = R2K['sy' + v] = 'し' + s;
    R2K['ch' + v] = R2K['ty' + v] = R2K['cy' + v] = 'ち' + s;
    R2K['j' + v] = R2K['zy' + v] = R2K['jy' + v] = 'じ' + s;
  }
}
export function romajiToKana(input: string): string {
  const s = input
    .normalize('NFKC')
    .toLowerCase()
    .replace(/ā/g, 'aa').replace(/ī/g, 'ii').replace(/ū/g, 'uu').replace(/ē/g, 'ee').replace(/ō/g, 'ou')
    .replace(/[^a-z']/g, '');
  let out = '';
  for (let i = 0; i < s.length; ) {
    const c = s[i];
    if (c === "'") {
      i++;
      continue;
    }
    // ん: "nn", "n'" , n before a consonant (not y) or at the end
    if (c === 'n') {
      const n1 = s[i + 1];
      if (n1 === 'n') { out += 'ん'; i += 2; continue; }
      if (n1 === "'" ) { out += 'ん'; i += 2; continue; }
      if (n1 === undefined || !/[aiueoy]/.test(n1)) { out += 'ん'; i += 1; continue; }
    }
    if (c === 'm' && /[bpm]/.test(s[i + 1] ?? '')) { out += 'ん'; i += 1; continue; }
    // っ: doubled consonant (and t before ch)
    if (/[bcdfghjkmpqrstvwxyz]/.test(c) && (s[i + 1] === c || (c === 't' && s[i + 1] === 'c'))) { out += 'っ'; i += 1; continue; }
    let matched = false;
    for (const len of [3, 2, 1]) {
      const k = R2K[s.slice(i, i + len)];
      if (k) { out += k; i += len; matched = true; break; }
    }
    if (!matched) { out += c; i++; }
  }
  return out;
}

export function levenshtein(a: string, b: string): number {
  const A = [...a], B = [...b];
  let prev = Array.from({ length: B.length + 1 }, (_, j) => j);
  for (let i = 1; i <= A.length; i++) {
    const cur = [i];
    for (let j = 1; j <= B.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (A[i - 1] === B[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[B.length];
}

// ---------- accepted forms for a unit ----------
export interface AnswerForms {
  kanji: string[];
  kana: string[]; // hiragana
  romaji: string[]; // canonical
  loose: string[]; // looseKey of each kana form
}

export function answerForms(u: Unit, parent?: Unit | null): AnswerForms {
  const kanji = new Set<string>();
  const kana = new Set<string>();
  const add = (name: string, stemKana: string | null, sufKana: string | null) => {
    kanji.add(normKanji(name));
    if (name.length > 1) kanji.add(normKanji(name.slice(0, -1)));
    if (stemKana != null) {
      kana.add(stemKana);
      if (sufKana) kana.add(stemKana + sufKana);
      // mixed notation: 庄内まち / しょうない町
      if (sufKana && name.length > 1) {
        kanji.add(normKanji(name.slice(0, -1) + sufKana));
        kanji.add(normKanji(stemKana + name.slice(-1)));
      }
    }
  };
  add(u.name, u.stemKana, u.suffixKana);
  if (parent) {
    kanji.add(normKanji(parent.name + u.name));
    if (parent.kana && u.kana) kana.add(parent.kana + u.kana);
  }
  const romaji = new Set<string>([...kana].map((k) => canonRomaji(toRomaji(k, false))));
  if (u.en) romaji.add(canonRomaji(u.en));
  return { kanji: [...kanji].filter(Boolean), kana: [...kana], romaji: [...romaji], loose: [...kana].map(looseKey) };
}

/** Judge a typed answer. */
export function judgeTyped(input: string, u: Unit, parent?: Unit | null): Verdict {
  const raw = input.trim();
  if (!raw) return 'wrong';
  const f = answerForms(u, parent);
  // English suffix words are formatting, not part of the name
  const stripped = raw.replace(/\s+(city|town|village|ward|special ward)$/i, '');

  if (isRomaji(stripped)) {
    const c = canonRomaji(stripped);
    if (f.romaji.includes(c)) return 'correct';
    const k = romajiToKana(stripped);
    if (f.loose.includes(looseKey(k))) return 'correct';
    if (minKanaDistance(k, f.kana) === 1) return 'close';
    if (c.length >= 5 && Math.min(...f.romaji.map((r) => levenshtein(c, r))) <= 2) return 'close';
    return 'wrong';
  }
  if (isKana(raw)) {
    const k = normKana(raw);
    // compare via romaji so ー / う / お spellings of long vowels are equivalent
    if (f.romaji.includes(canonRomaji(toRomaji(k, false))) || f.loose.includes(looseKey(k))) return 'correct';
    if (minKanaDistance(k, f.kana) === 1) return 'close';
    return 'wrong';
  }
  // kanji (possibly mixed with kana)
  const nk = normKanji(raw.replace(LONG_DASH, 'ー'));
  if (f.kanji.includes(nk)) return 'correct';
  const dK = Math.min(...f.kanji.map((x) => levenshtein(nk, x)));
  const full = normKanji(u.name);
  if (dK === 1 && full.length >= 2 && nk.length >= 2) return 'close';
  return 'wrong';
}

function minKanaDistance(k: string, forms: string[]): number {
  let best = Infinity;
  for (const f of forms) {
    const K = enlargeKana(k), F = enlargeKana(f);
    best = Math.min(best, levenshtein(K, F), levenshtein(K, longVowelMarks(F)), levenshtein(longVowelMarks(K), longVowelMarks(F)));
  }
  return best;
}
