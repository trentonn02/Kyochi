// Sub-prefectures (北海道の振興局, 東京都の支庁). New places are introduced one sub-prefecture at a time, in the order
// below; the maps can draw the borders between them. Hokkaido's come from the data (Unit.subpref); Tokyo's island
// 支庁 are listed here (the mainland has none — it forms the first batch).
import type { Unit } from '../data/types';

/** Introduction order per prefecture ('' = places without a sub-prefecture). */
export const SUBPREF_ORDER: Record<string, string[]> = {
  '01': [
    '空知総合振興局',
    '石狩振興局',
    '後志総合振興局',
    '胆振総合振興局',
    '日高振興局',
    '渡島総合振興局',
    '檜山振興局',
    '上川総合振興局',
    '留萌振興局',
    '宗谷総合振興局',
    'オホーツク総合振興局',
    '十勝総合振興局',
    '釧路総合振興局',
    '根室振興局',
  ],
  '13': ['', '大島支庁', '三宅支庁', '八丈支庁', '小笠原支庁'],
};

const TOKYO_SHICHO: Record<string, string> = {
  '13361': '大島支庁', // 大島町
  '13362': '大島支庁', // 利島村
  '13363': '大島支庁', // 新島村
  '13364': '大島支庁', // 神津島村
  '13381': '三宅支庁', // 三宅村
  '13382': '三宅支庁', // 御蔵島村
  '13401': '八丈支庁', // 八丈町
  '13402': '八丈支庁', // 青ヶ島村
  '13421': '小笠原支庁', // 小笠原村
};

/** The sub-prefecture a unit belongs to, or null. */
export function subprefOf(u: Pick<Unit, 'code' | 'subpref'>): string | null {
  return u.subpref ?? TOKYO_SHICHO[u.code] ?? null;
}

/** Does this prefecture have sub-prefectures? */
export const hasSubprefs = (pref: string) => pref in SUBPREF_ORDER;

/**
 * Batch rank of a unit within its prefecture (lower = introduced earlier). Prefectures without sub-prefectures
 * are one batch (rank 0); a sub-prefecture missing from the order list goes last.
 */
export function subprefRank(u: Pick<Unit, 'code' | 'pref' | 'subpref'>): number {
  const order = SUBPREF_ORDER[u.pref];
  if (!order) return 0;
  const i = order.indexOf(subprefOf(u) ?? '');
  return i < 0 ? order.length : i;
}
