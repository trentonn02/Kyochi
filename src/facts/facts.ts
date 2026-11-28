// Fun-fact database: structured, sourced facts rendered via bilingual templates.
import type { AtlasDB } from '../data/db';
import type { Lang } from '../i18n/strings';
import { getMeta, setMeta } from '../storage/store';

export type Verification = 'dataset' | 'wikidata' | 'curated' | 'unverified';
export interface Fact {
  id: string;
  type: string;
  data: any;
  category?: string;
  source: { name: string; url: string };
  verification: Verification;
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

  of(code: string): Fact[] {
    return this.facts[code] ?? [];
  }

  /**
   * Next fact to show for a unit, rotating through all of them (persisted).
   * Interesting (Wikidata/curated) facts are preferred; dataset facts fill in.
   */
  next(code: string): Fact | null {
    const list = this.of(code);
    if (!list.length) return null;
    const rich = list.filter((f) => f.verification !== 'dataset' && f.type !== 'population');
    const basic = list.filter((f) => !rich.includes(f));
    // interleave: rich, rich, basic, rich, rich, basic …
    const seq: Fact[] = [];
    let i = 0, j = 0;
    while (i < rich.length || j < basic.length) {
      if (i < rich.length) seq.push(rich[i++]);
      if (i < rich.length) seq.push(rich[i++]);
      if (j < basic.length) seq.push(basic[j++]);
    }
    const c = this.cursors[code] ?? 0;
    this.cursors[code] = c + 1;
    void setMeta('factCursors', this.cursors);
    return seq[c % seq.length];
  }
}

const num = (n: number, lang: Lang) => n.toLocaleString(lang === 'ja' ? 'ja-JP' : 'en-US');
const date = (d: string, lang: Lang) => {
  const [y, m, day] = d.split('-').map(Number);
  if (lang === 'ja') return day && day !== 1 ? `${y}年${m}月${day}日` : m && m !== 1 ? `${y}年${m}月` : `${y}年`;
  return new Date(Date.UTC(y, (m || 1) - 1, day || 1)).toLocaleDateString('en-GB', { year: 'numeric', month: day && day !== 1 ? 'long' : m && m !== 1 ? 'long' : undefined, day: day && day !== 1 ? 'numeric' : undefined, timeZone: 'UTC' });
};
const nm = (o: { ja?: string; en?: string | null }, lang: Lang) => (lang === 'en' && o.en ? o.en : o.ja ?? o.en ?? '');

/** Render a fact as a sentence in the given language. */
export function renderFact(f: Fact, lang: Lang, db: AtlasDB, unitCode: string): string {
  const d = f.data;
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
    case 'area':
      if (d.rank)
        return lang === 'ja'
          ? `面積は約${num(d.km2, lang)} km²で、${db.pref(u.pref)!.name}の${d.of}市町村（区）の中で${d.rank === 1 ? '最も広い' : d.rank === d.of ? '最も狭い' : `${d.rank}番目の広さ`}です。`
          : `${uname} covers about ${num(d.km2, lang)} km², ${d.rank === 1 ? 'the largest' : d.rank === d.of ? 'the smallest' : `ranked ${d.rank} of ${d.of}`} among the municipalities of ${db.pref(u.pref)!.en} Prefecture.`;
      return lang === 'ja' ? `面積は約${num(d.km2, lang)} km²です。` : `${uname} covers about ${num(d.km2, lang)} km².`;
    case 'parts':
      return lang === 'ja'
        ? `区域は${num(d.n, lang)}の離れた陸地（島や岩礁を含む）から成ります。`
        : `Its territory is made up of ${num(d.n, lang)} separate pieces of land, including islands and rocks.`;
    case 'gun':
      return lang === 'ja'
        ? `${d.gun}に属しています${d.siblings.length ? `（同じ郡：${list(d.siblings)}）` : '（郡内で唯一の町村）'}。`
        : `It belongs to ${d.gun} district${d.siblings.length ? `, together with ${list(d.siblings)}` : ', as its only town or village'}.`;
    case 'wards':
      return lang === 'ja' ? `政令指定都市で、${d.n}の行政区（${list(d.codes, 8)}）に分かれています。` : `A designated city divided into ${d.n} wards: ${list(d.codes, 8)}.`;
    case 'parentCity':
      return lang === 'ja' ? `${unitName(d.code)}の${d.n}区のひとつです。独立した市町村ではなく、市の行政区です。` : `One of the ${d.n} wards of ${unitName(d.code)} — an administrative ward, not an independent municipality.`;
    case 'neighbors':
      return lang === 'ja' ? `陸地で接しているのは ${list(d.codes, 6)} です。` : `It shares land borders with ${list(d.codes, 6)}.`;
    case 'noLandNeighbors':
      return lang === 'ja' ? `他の市区町村と陸地で接していません。` : `It has no land border with any other municipality.`;
    case 'population':
      return lang === 'ja' ? `人口は${num(d.value, lang)}人（${date(d.date, lang)}）。` : `Population: ${num(d.value, lang)} (${date(d.date, lang)}).`;
    case 'highest':
      return lang === 'ja'
        ? `域内の最高地点は${d.ja}${d.elev ? `（標高${num(Math.round(d.elev), lang)} m）` : ''}です。`
        : `Its highest point is ${nm(d, lang)}${d.elev ? ` (${num(Math.round(d.elev), lang)} m)` : ''}.`;
    case 'twin':
      return lang === 'ja' ? `${d.countryJa}の${d.ja}と姉妹都市・友好都市の関係にあります。` : `It is twinned with ${d.en}, ${d.countryEn}.`;
    case 'born': {
      const occ = d.occ?.length ? (lang === 'ja' ? d.occ.map((o: any) => o.ja).join('・') : d.occ.map((o: any) => o.en).filter(Boolean).join(', ')) : '';
      const y = d.year && d.year > 0 ? (lang === 'ja' ? `${d.year}年生まれ` : `b. ${d.year}`) : '';
      return lang === 'ja'
        ? `${d.ja}${occ || y ? `（${[occ, y].filter(Boolean).join('、')}）` : ''}の出生地です。`
        : `Birthplace of ${nm(d, lang)}${occ || y ? ` (${[occ, y].filter(Boolean).join(', ')})` : ''}.`;
    }
    case 'place': {
      const h = d.heritage?.length ? (lang === 'ja' ? `　${d.heritage.map((x: any) => x.ja).join('・')}` : ` — ${d.heritage.map((x: any) => x.en ?? x.ja).join(', ')}`) : '';
      return lang === 'ja'
        ? `${d.ja}${d.clsJa ? `（${d.clsJa}）` : ''}があります。${h}`
        : `Home to ${nm(d, lang)}${d.clsEn ? ` (${d.clsEn})` : ''}.${h}`;
    }
    case 'text':
      return lang === 'en' && d.en ? d.en : d.ja;
    default:
      return '';
  }
}
