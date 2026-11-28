import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { FactsDB, type Fact } from './facts';

const mk = (n: number, tier: 'rich' | 'basic' = 'rich'): Fact[] =>
  Array.from({ length: n }, (_, i) => ({ id: `f${tier}${i}`, type: 'text', text: { ja: `${i}` }, source: { name: 's', url: 'u' }, verification: 'curated', tier }));

describe('fact rotation', () => {
  it('shows every fact once per cycle and never repeats back-to-back', () => {
    for (const n of [2, 3, 5, 9, 14]) {
      const list = mk(n);
      const seq = Array.from({ length: n * 6 }, (_, c) => FactsDB.at('13101', list, c).id);
      for (let k = 0; k < 6; k++) expect(new Set(seq.slice(k * n, (k + 1) * n)).size).toBe(n);
      for (let i = 1; i < seq.length; i++) expect(seq[i]).not.toBe(seq[i - 1]);
    }
  });
  it('varies the order between cycles', () => {
    const list = mk(8);
    const a = Array.from({ length: 8 }, (_, c) => FactsDB.at('26104', list, c).id).join();
    const b = Array.from({ length: 8 }, (_, c) => FactsDB.at('26104', list, c + 8).id).join();
    expect(a).not.toBe(b);
  });
  it('uses basic facts only when nothing richer exists', () => {
    const db = new FactsDB({ a: [...mk(2), ...mk(3, 'basic')], b: mk(3, 'basic') }, {});
    expect(db.pool('a').every((f) => f.tier !== 'basic')).toBe(true);
    expect(db.pool('b')).toHaveLength(3);
    expect(db.pool('zzz')).toHaveLength(0);
  });
});
