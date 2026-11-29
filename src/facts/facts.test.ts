import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { FactsDB, type Fact } from './facts';

const mk = (n: number, priority = 2, p = 'f'): Fact[] =>
  Array.from({ length: n }, (_, i) => ({ id: `${p}${priority}-${i}`, category: priority ? 'landmark' : 'statistics', priority, text: { ja: `${i}` }, source: { name: 's', url: 'u' }, verification: 'curated' }));

// seeded PRNG so the tests are deterministic
const rng = (seed = 1) => () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);

describe('fact rotation', () => {
  it('never repeats a fact back-to-back, and keeps recent ones out', () => {
    for (const n of [2, 3, 5, 9, 14]) {
      const db = new FactsDB({ x: mk(n) }, {}, rng(n));
      const seq = Array.from({ length: 200 }, () => db.next('x')!.id);
      const w = Math.max(1, Math.floor(n / 3));
      for (let i = 1; i < seq.length; i++) expect(seq.slice(Math.max(0, i - w), i)).not.toContain(seq[i]);
      expect(new Set(seq).size).toBe(n); // every fact eventually appears
    }
  });
  it('shows a single fact every time', () => {
    const db = new FactsDB({ x: mk(1) }, {}, rng());
    expect([db.next('x'), db.next('x')].map((f) => f!.id)).toEqual(['f2-0', 'f2-0']);
  });
  it('favours higher-priority facts', () => {
    const db = new FactsDB({ x: [...mk(3, 3, 'a'), ...mk(3, 1, 'b')] }, {}, rng(7));
    const seq = Array.from({ length: 600 }, () => db.next('x')!.priority);
    expect(seq.filter((p) => p === 3).length).toBeGreaterThan(seq.filter((p) => p === 1).length * 2);
  });
  it('uses statistics only when nothing better exists', () => {
    const db = new FactsDB({ a: [...mk(2), ...mk(3, 0)], b: mk(3, 0) }, {});
    expect(db.pool('a').every((f) => f.priority > 0)).toBe(true);
    expect(db.pool('b')).toHaveLength(3);
    expect(db.pool('zzz')).toHaveLength(0);
    expect(db.next('zzz')).toBeNull();
  });
});
