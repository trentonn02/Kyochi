// Typed country names: Japanese (katakana, hiragana, kanji) or English, whichever language the app is in.
import type { Country } from './data';

export type Verdict = 'correct' | 'close' | 'wrong';

const isLatin = (s: string) => /^[a-z]/i.test(s.normalize('NFD').trim());

/** spelling differences that don't matter: hiragana/katakana, ・ and spaces, long-vowel marks, ヴ, accents, capitals */
export function normName(s: string): string {
  const x = s.normalize('NFKC').trim();
  if (isLatin(x))
    return x
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/&/g, ' and ')
      .replace(/^the\s+/, '')
      .replace(/[^a-z]/g, '');
  return x
    .replace(/[\u3041-\u3096]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0x60))
    .replace(/ヴァ/g, 'バ')
    .replace(/ヴィ/g, 'ビ')
    .replace(/ヴェ/g, 'ベ')
    .replace(/ヴォ/g, 'ボ')
    .replace(/ヴ/g, 'ブ')
    .replace(/[\s・･=＝\-‐–—ー]/g, '');
}

/** letters to add, drop or change; `swaps`: two neighbors in the wrong order count as one mistake instead of two */
function distance(a: string, b: string, swaps = false): number {
  let before: number[] = [];
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (swaps && i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) cur[j] = Math.min(cur[j], before[j - 2] + 1);
    }
    before = prev;
    prev = cur;
  }
  return prev[b.length];
}

const forms = (c: Country) => [c.name, c.en, ...c.alt].map(normName);

/** half a name shared by two countries: right as far as it goes, but which one? */
const AMBIGUOUS = ['コンゴ', 'Congo', 'ドミニカ', 'Dominican', '朝鮮', 'Korea', 'コリア'].map(normName);

/** real places that are not a misspelling of the country they look like (Serbia, Finland, Tanzania, …) */
const OTHER_PLACES = ['Siberia', 'シベリア', 'England', 'Lapland', 'Greenland', 'Tasmania', 'Chechnya', 'Polynesia', 'Melanesia', 'Persia', 'Prussia', 'Iberia'].map(normName);
const DIRECTIONS = ['north', 'south', 'east', 'west', '北', '南', '東', '西'];
/** how many mistakes a name of this length may have */
const allowance = (n: number, latin: boolean) => (latin ? (n < 4 ? 0 : n < 6 ? 1 : n < 9 ? 2 : n < 13 ? 3 : 4) : n < 3 ? 0 : n < 7 ? 1 : 2);
/** the first letter as it sounds: a name is misspelled in many ways, but hardly ever starts with another sound */
const firstSound = (s: string) => {
  const c = s.normalize('NFD')[0];
  return 'kq'.includes(c) ? 'c' : 'yi'.includes(c) ? 'e' : c === 'j' ? 'g' : c === 'z' ? 's' : c;
};

/** mistakes between two spellings; y for i (Lybia, Siria) is none */
const mistakes = (a: string, b: string) => distance(a.replace(/y/g, 'i'), b.replace(/y/g, 'i'), true);

/** Misspelled, but clearly this country: near its name, and nearer to it than to any other country's. */
export function isMisspelling(input: string, c: Country, all: Country[]): boolean {
  const x = normName(input);
  const latin = /^[a-z]/.test(x);
  if (!x || OTHER_PLACES.includes(x) || AMBIGUOUS.includes(x)) return false;
  const sameScript = (f: string) => /^[a-z]/.test(f) === latin;
  const near = forms(c)
    .filter((f) => sameScript(f) && firstSound(f) === firstSound(x) && DIRECTIONS.every((d) => !x.includes(d) || f.includes(d)))
    .map((f) => ({ d: mistakes(x, f), max: allowance(f.length, latin) }))
    .filter((m) => m.d <= m.max);
  if (!near.length) return false;
  const mine = Math.min(...near.map((m) => m.d));
  const others = [...AMBIGUOUS, ...OTHER_PLACES, ...all.filter((o) => o.code !== c.code).flatMap(forms)];
  return others.every((f) => !sameScript(f) || mistakes(x, f) > mine);
}

export function judgeCountry(input: string, c: Country, all: Country[]): Verdict {
  const x = normName(input);
  if (!x) return 'wrong';
  const own = forms(c);
  if (own.includes(x)) return 'correct';
  // another country's name is never "almost right", however alike (ガンビア / ザンビア, Niger / Nigeria)
  if (all.some((o) => o.code !== c.code && forms(o).includes(x))) return 'wrong';
  if (AMBIGUOUS.includes(x) && own.some((f) => f.includes(x))) return 'close';
  const latin = /^[a-z]/.test(x);
  return own.some((f) => /^[a-z]/.test(f) === latin && f.length >= 3 && distance(x, f) <= (latin && f.length >= 8 ? 2 : 1)) ? 'close' : 'wrong';
}
