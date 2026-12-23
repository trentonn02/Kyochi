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

function distance(a: string, b: string): number {
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}

const forms = (c: Country) => [c.name, c.en, ...c.alt].map(normName);

/** half a name shared by two countries: right as far as it goes, but which one? */
const AMBIGUOUS = ['コンゴ', 'Congo', 'ドミニカ', 'Dominican', '朝鮮', 'Korea', 'コリア'].map(normName);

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
