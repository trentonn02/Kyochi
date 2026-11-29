// Fun-fact database. Content lives in public/data/facts.json, compiled by scripts/build-facts.mjs from
// data/facts/**/*.json — facts can be added or changed without touching the app.
import type { Lang } from '../i18n/strings';
import { getMeta, setMeta } from '../storage/store';

/**
 * official   — the cited page is an official record of this exact item (e.g. 文化庁 国指定文化財等データベース)
 * curated    — written by hand in our own words and checked against the cited source
 * imported   — taken from an external dataset by scripts/import-facts.mjs
 * dataset    — derived from official geodata (N03)
 * wikidata   — community-sourced structured data (CC0)
 * unverified — awaiting checking
 */
export type Verification = 'official' | 'curated' | 'imported' | 'dataset' | 'wikidata' | 'unverified';
export type FactCategory =
  | 'landmark' | 'history' | 'nature' | 'festival' | 'food' | 'craft' | 'industry' | 'people' | 'culture'
  | 'architecture' | 'record' | 'other' | 'geography' | 'statistics';
type Text = { ja?: string | null; en?: string | null };
export interface Fact {
  id: string;
  category: FactCategory;
  /** 3 hand-written · 2 specific/interesting · 1 generic mention · 0 statistic (shown only when nothing else exists) */
  priority: number;
  title?: Text;
  text: Text;
  source: { name: string; url?: string | null };
  more?: { name: string; url: string }[];
  /** relevant date or historical period */
  period?: string | { ja: string; en: string } | null;
  verification: Verification;
  qid?: string;
  /** for facts a designated city borrows from one of its wards */
  ward?: string;
}

const RECENT = 8; // remembered fact ids per unit

export class FactsDB {
  private recent: Record<string, string[]> = {};
  constructor(private facts: Record<string, Fact[]>, readonly order: Record<string, number>, private rand: () => number = Math.random) {}

  static async load(): Promise<FactsDB> {
    const base = document.baseURI;
    const [f, o, recent] = await Promise.all([
      fetch(new URL('data/facts.json', base)).then((r) => (r.ok ? r.json() : { facts: {} })).catch(() => ({ facts: {} })),
      fetch(new URL('data/order.json', base)).then((r) => (r.ok ? r.json() : {})).catch(() => ({})),
      getMeta<Record<string, string[]>>('factRecent'),
    ]);
    const db = new FactsDB(f.facts ?? {}, o);
    db.recent = recent ?? {};
    return db;
  }

  /** All facts of a unit, highest priority first. */
  of(code: string): Fact[] {
    return this.facts[code] ?? [];
  }

  /** The facts worth showing: everything above priority 0, or the statistics if a place has nothing else. */
  pool(code: string): Fact[] {
    const list = this.of(code);
    const good = list.filter((f) => f.priority > 0);
    return good.length ? good : list;
  }

  /**
   * A random fact for a unit. Higher-priority facts are picked more often (weight = (priority+1)²), and the
   * most recently shown facts are skipped so nothing repeats soon. History persists across sessions.
   */
  next(code: string): Fact | null {
    const pool = this.pool(code);
    if (!pool.length) return null;
    const recent = this.recent[code] ?? [];
    const f = FactsDB.pick(pool, recent, this.rand);
    this.recent[code] = [...recent.filter((id) => id !== f.id), f.id].slice(-RECENT);
    void setMeta('factRecent', this.recent);
    return f;
  }

  static pick(pool: Fact[], recent: string[], rand: () => number): Fact {
    if (pool.length === 1) return pool[0];
    // skip the last ⌊n/3⌋ shown (at least the last one): no back-to-back repeats, a 2-fact place alternates,
    // and the window stays small enough that high-priority facts still come up more often
    const avoid = new Set(recent.slice(-Math.max(1, Math.floor(pool.length / 3))));
    const cands = pool.filter((f) => !avoid.has(f.id));
    const list = cands.length ? cands : pool;
    const w = list.map((f) => (Math.max(0, f.priority) + 1) ** 2);
    let r = rand() * w.reduce((a, b) => a + b, 0);
    for (let i = 0; i < list.length; i++) if ((r -= w[i]) < 0) return list[i];
    return list[list.length - 1];
  }
}

/** The fact's sentence in the given language (falls back to the other language). */
export function renderFact(f: Fact, lang: Lang): string {
  return (lang === 'en' ? f.text.en || f.text.ja : f.text.ja || f.text.en) ?? '';
}
export function factTitle(f: Fact, lang: Lang): string | null {
  return f.title ? (lang === 'en' ? f.title.en || f.title.ja : f.title.ja || f.title.en) ?? null : null;
}
