// Fun-fact database: structured, sourced facts rendered via bilingual templates.
import type { AtlasDB } from '../data/db';
import type { Lang } from '../i18n/strings';
import { getMeta, setMeta } from '../storage/store';

/**
 * official  — the cited page is an official government record of this exact item (e.g. 文化庁 国指定文化財等データベース)
 * curated   — written by hand in our own words and checked against the cited source
 * dataset   — derived from official geodata (N03)
 * wikidata  — community-sourced structured data (CC0)
 * unverified — awaiting checking
 */
export type Verification = 'official' | 'curated' | 'dataset' | 'wikidata' | 'unverified';
export type FactCategory = 'landmark' | 'history' | 'nature' | 'festival' | 'food' | 'craft' | 'people' | 'culture' | 'architecture' | 'record' | 'geography';
export interface Fact {
  id: string;
  type: string;
  /** pre-rendered text (schema 2) */
  text?: { ja: string; en?: string | null };
  /** structured payload (older builds) */
  data?: any;
  qid?: string;
  designation?: string;
  ward?: string;
  category?: FactCategory | string;
  /** short title, e.g. the landmark name */
  title?: { ja: string; en?: string | null };
  /** relevant date or historical period (free text, e.g. "1601", "江戸時代 / Edo period") */
  period?: string | { ja: string; en: string } | null;
  source: { name: string; url: string };
  /** additional corroborating sources */
  more?: { name: string; url: string }[];
  verification: Verification;
  /** 'basic' facts (geography statistics) are only shown when a place has nothing better */
  tier?: 'rich' | 'basic';
}

// Small deterministic PRNG so a unit's shuffle order is stable between sessions.
const hash = (s: string) => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
};
function shuffled<T>(xs: T[], seed: number): T[] {
  const a = xs.slice();
  let s = seed || 1;
  for (let i = a.length - 1; i > 0; i--) {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    const j = s % (i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export class FactsDB {
  private cursors: Record<string, number> = {};
  constructor(private facts: Record<string, Fact[]>, readonly order: Record<string, number>) {}

  static async load(): Promise<FactsDB> {
    const base = document.baseURI;
    const [f, o, cursors] = await Promise.all([
      fetch(new URL('data/facts.json', base)).then((r) => (r.ok ? r.json() : { facts: {} })).catch(() => ({ facts: {} })),
      fetch(new URL('data/order.json', base)).then((r) => (r.ok ? r.json() : {})).catch(() => ({})),
      getMeta<Record<string, number>>('factCursors'),
    ]);
    const db = new FactsDB(f.facts ?? {}, o);
    db.cursors = cursors ?? {};
    return db;
  }

  /** All facts of a unit. */
  of(code: string): Fact[] {
    return this.facts[code] ?? [];
  }

  /** The facts worth showing: rich ones if any exist, otherwise the basic fallback. */
  pool(code: string): Fact[] {
    const list = this.of(code);
    const rich = list.filter((f) => f.tier !== 'basic');
    return rich.length ? rich : list;
  }

  /**
   * Next fact to show for a unit. Facts are shown in a shuffled cycle: every fact appears once before any
   * repeats, the order differs from cycle to cycle, and a new cycle never starts with the fact that ended
   * the previous one. The position is persisted, so rotation continues across sessions.
   */
  next(code: string): Fact | null {
    const list = this.pool(code);
    if (!list.length) return null;
    const c = this.cursors[code] ?? 0;
    this.cursors[code] = c + 1;
    void setMeta('factCursors', this.cursors);
    return FactsDB.at(code, list, c);
  }

  static at(code: string, list: Fact[], c: number): Fact {
    const n = list.length;
    if (n === 1) return list[0];
    if (n === 2) return list[(c + hash(code)) % 2]; // simple alternation
    const cycle = Math.floor(c / n);
    const perm = shuffled(list, hash(code) + cycle * 7919);
    if (cycle > 0) {
      const prev = shuffled(list, hash(code) + (cycle - 1) * 7919);
      if (perm[0] === prev[n - 1]) [perm[0], perm[1]] = [perm[1], perm[0]];
    }
    return perm[c % n];
  }
}

const num = (n: number, lang: Lang) => n.toLocaleString(lang === 'ja' ? 'ja-JP' : 'en-US');
const nm = (o: { ja?: string; en?: string | null } | null | undefined, lang: Lang) => (o ? (lang === 'en' && o.en ? o.en : o.ja ?? o.en ?? '') : '');

/**
 * Render a fact as a sentence in the given language. Facts built by scripts/build-facts.mjs (schema 2) are
 * pre-rendered in both languages; the templates below only serve facts.json files from older builds.
 */
export function renderFact(f: Fact, lang: Lang, db: AtlasDB, unitCode: string): string {
  if (f.text) return lang === 'en' && f.text.en ? f.text.en : f.text.ja;
  const d = f.data ?? {};
  const u = db.unit(unitCode)!;
  const uname = lang === 'en' ? u.en ?? u.fullName : u.fullName;
  const unitName = (code: string) => {
    const x = db.unit(code);
    return x ? (lang === 'en' ? x.en ?? x.fullName : x.fullName) : code;
  };
  const list = (codes: string[], max = 5) => {
    const names = codes.slice(0, max).map(unitName);
    const more = codes.length - names.length;
    return lang === 'ja' ? names.join('、') + (more > 0 ? ` ほか${more}` : '') : names.join(', ') + (more > 0 ? ` and ${more} more` : '');
  };
  switch (f.type) {
    case 'text':
      return lang === 'en' && d.en ? d.en : d.ja;
    case 'area':
      return lang === 'ja' ? `面積は約${num(d.km2, lang)} km²です。` : `${uname} covers about ${num(d.km2, lang)} km².`;
    case 'parts':
      return lang === 'ja' ? `区域は${num(d.n, lang)}の離れた陸地（島や岩礁を含む）から成ります。` : `Its territory is made up of ${num(d.n, lang)} separate pieces of land.`;
    case 'noLandNeighbors':
      return lang === 'ja' ? `他の市区町村と陸地で接していません。` : `It has no land border with any other municipality.`;
    case 'highest':
      return lang === 'ja' ? `域内の最高地点は${d.ja}です。` : `Its highest point is ${nm(d, lang)}.`;
    case 'gun':
      return lang === 'ja' ? `${d.gun}に属しています。` : `It belongs to ${d.gun} district.`;
    case 'neighbors':
      return lang === 'ja' ? `陸地で接しているのは ${list(d.codes, 6)} です。` : `It shares land borders with ${list(d.codes, 6)}.`;
    case 'born':
      return lang === 'ja' ? `${d.ja}の出生地です。` : `Birthplace of ${nm(d, lang)}.`;
    case 'place':
      return lang === 'ja' ? `${d.ja}${d.clsJa ? `（${d.clsJa}）` : ''}があります。` : `Home to ${nm(d, lang)}${d.clsEn ? ` (${d.clsEn})` : ''}.`;
    case 'twin':
      return lang === 'ja' ? `${d.countryJa}の${d.ja}と姉妹都市・友好都市の関係にあります。` : `It is twinned with ${d.en}, ${d.countryEn}.`;
    default:
      return '';
  }
}