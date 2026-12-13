// Planner tests against the REAL geographic database (public/data/units.json).
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { AtlasDB } from '../data/db';
import { Planner, UNLIMITED } from './planner';
import { applyReview, newCard } from '../srs/scheduler';
import type { Card, Direction } from '../srs/types';
import { cardId } from '../srs/types';
import { studyDay } from '../srs/day';

const raw = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../public/data/units.json'), 'utf8'));
const db = new AtlasDB(raw);
const ALL = { city: true, town: true, village: true, specialWard: true, cityWard: true };
const settings = { categories: ALL, includeNorthern: false, newPerDay: 20 };

class MemCards {
  m = new Map<string, Card>();
  get(u: string, d: Direction) {
    return this.m.get(cardId(u, d));
  }
  newIntroducedToday(_now: number, pref: string) {
    return [...this.m.values()].filter((c) => c.dir === 'recognize' && c.unit.slice(0, 2) === pref).length;
  }
  answer(u: string, d: Direction, g: 1 | 3, now: number) {
    const c = this.get(u, d) ?? newCard(u, d, now);
    this.m.set(c.id, applyReview(c, g, now));
  }
}

describe('daily progression limit', () => {
  it('extra practice prefers places that can still grow; the limit is reached when none can', () => {
    const now = Date.now();
    const today = studyDay(now);
    const villages = { city: false, town: false, village: true, specialWard: false, cityWard: false };
    const cards = new MemCards();
    const p = new Planner(db, { type: 'pref', code: '13' }, { ...settings, categories: villages }, cards);
    // every village learned (both skills), reviewed earlier today and already given today's one boost
    for (const u of p.units)
      for (const d of ['recognize', 'locate'] as Direction[])
        cards.m.set(cardId(u.code, d), { ...newCard(u.code, d, now - 86_400_000), state: 'review', stability: 8, difficulty: 5, reps: 4, correct: 4, lastReview: now - 3_600_000, due: now + 7 * 86_400_000, boostDay: today });
    expect(p.dailyLimitReached(now)).toBe(true);
    // one skill hasn't had its boost yet: it can still grow, and extra practice goes there first
    const open = p.units[3].code;
    cards.m.set(cardId(open, 'locate'), { ...cards.get(open, 'locate')!, boostDay: undefined });
    expect(p.dailyLimitReached(now)).toBe(false);
    const it = p.next(now, { practiceAhead: true })!;
    expect(it.unit).toBe(open);
    expect(it.kind).toBe('locate');
    // random study prefers it too
    expect(p.randomNext(now)?.unit).toBe(open);
  });
});

describe('sub-prefecture batches', () => {
  it('introduces Hokkaido one 振興局 at a time, in the set order', () => {
    const cards = new MemCards();
    const p = new Planner(db, { type: 'pref', code: '01' }, { ...settings, newPerDay: UNLIMITED }, cards);
    const order: string[] = [];
    let now = Date.now();
    for (let i = 0; i < 3000 && order.length < 120; i++) {
      const it = p.next(now, { practiceAhead: false });
      if (!it) { now += 11 * 60_000; continue; }
      if (it.kind === 'intro') order.push(db.unit(it.unit)!.subpref ?? '');
      cards.answer(it.unit, it.kind === 'locate' ? 'locate' : 'recognize', 3, now);
      p.noteAnswered();
      now += 30_000;
    }
    const batches = order.filter((s, i) => i === 0 || s !== order[i - 1]);
    expect(batches.slice(0, 5)).toEqual(['空知総合振興局', '石狩振興局', '後志総合振興局', '胆振総合振興局', '日高振興局']);
    expect(new Set(batches).size).toBe(batches.length); // never returns to a finished 振興局
  });
});

describe('new-places limit', () => {
  it('stops introducing at newPerDay, and never with "no limit" (-1)', () => {
    const now = Date.now();
    const introduce = (newPerDay: number) => {
      const cards = new MemCards();
      const p = new Planner(db, { type: 'pref', code: '13' }, { ...settings, newPerDay }, cards);
      let n = 0;
      for (let i = 0; i < 300; i++) {
        const it = p.next(now);
        if (!it) break;
        if (it.kind === 'intro') n++;
        cards.answer(it.unit, it.kind === 'locate' ? 'locate' : 'recognize', 3, now);
        p.noteAnswered();
      }
      return { n, left: p.summary(now).newLeft };
    };
    expect(introduce(5).n).toBe(5);
    const unl = introduce(UNLIMITED);
    expect(unl.n).toBeGreaterThan(20);
    expect(Number.isFinite(unl.left)).toBe(true);
  });
});

describe('per-prefecture review settings', () => {
  it('each prefecture has its own daily new-place allowance', () => {
    const now = Date.now();
    const cards = new MemCards();
    // Kanto region: Tokyo limited to 2, Chiba to 3, the other prefectures use the default (0 here)
    const p = new Planner(db, { type: 'region', id: db.regionOfPref('13').id }, { ...settings, newPerDay: 0, prefReview: { '13': { newPerDay: 2 }, '12': { newPerDay: 3 } } }, cards);
    const byPref: Record<string, number> = {};
    for (let i = 0; i < 200; i++) {
      const it = p.next(now);
      if (!it) break;
      if (it.kind === 'intro') byPref[db.unit(it.unit)!.pref] = (byPref[db.unit(it.unit)!.pref] ?? 0) + 1;
      cards.answer(it.unit, it.kind === 'locate' ? 'locate' : 'recognize', 3, now);
      p.noteAnswered();
    }
    expect(byPref).toEqual({ '13': 2, '12': 3 });
  });
});

describe('Anki-style sessions', () => {
  it('runs until nothing is left for today, then stops', () => {
    const cards = new MemCards();
    const p = new Planner(db, { type: 'pref', code: '13' }, { ...settings, newPerDay: 5 }, cards, 9);
    let now = Date.UTC(2026, 0, 1, 9);
    let n = 0;
    for (; n < 500; n++) {
      const it = p.next(now);
      if (!it) break;
      cards.answer(it.unit, it.kind === 'locate' ? 'locate' : 'recognize', 3, now);
      p.noteAnswered();
      now += 15_000;
    }
    expect(n).toBeLessThan(500); // the session ends by itself
    const s = p.summary(now);
    expect(s.newLeft).toBe(0);
    expect(s.due).toBe(0);
    // every introduced place has finished its learning steps (learned ahead within the session)
    expect(s.learning).toBe(0);
  });
});

describe('mixing new places into the pool', () => {
  it('practices recently introduced places between introductions instead of introducing them all at once', () => {
    const cards = new MemCards();
    const p = new Planner(db, { type: 'pref', code: '13' }, settings, cards, 5);
    let now = Date.UTC(2026, 0, 1);
    const kinds: string[] = [];
    for (let i = 0; i < 40; i++) {
      const it = p.next(now);
      if (!it) break;
      kinds.push(it.kind);
      if (it.kind === 'intro') {
        // the app follows each introduction with a first recognition question (counted as an answer)
        cards.answer(it.unit, 'recognize', 3, now);
      } else cards.answer(it.unit, it.kind === 'locate' ? 'locate' : 'recognize', 3, now);
      p.noteAnswered();
      now += 20_000;
    }
    const intros = kinds.filter((k) => k === 'intro').length;
    expect(intros).toBeGreaterThan(5); // new places keep coming…
    expect(intros).toBeLessThan(kinds.length * 0.6); // …but mixed with practice
    // never four introductions in a row
    expect(kinds.join(',')).not.toContain('intro,intro,intro,intro');
  });
});

describe('scope', () => {
  it('prefecture scope contains exactly that prefecture’s learning units', () => {
    const p = new Planner(db, { type: 'pref', code: '12' }, settings, new MemCards());
    expect(p.units.every((u) => u.pref === '12')).toBe(true);
    expect(p.units.length).toBe(60); // 37 市 (incl. 千葉市) + 6 区 + 16 町 + 1 村
  });
  it('category toggles filter without touching progress', () => {
    const p = new Planner(db, { type: 'pref', code: '13' }, { ...settings, categories: { ...ALL, specialWard: false } }, new MemCards());
    expect(p.units.some((u) => u.kind === 'special-ward')).toBe(false);
  });
  it('japan scope = all learning units (northern territories excluded by default)', () => {
    const p = new Planner(db, { type: 'japan' }, settings, new MemCards());
    expect(p.units.length).toBe(1912);
  });
});

describe('progressive learning', () => {
  it('first encounter is an introduction; locate questions only appear after recognition graduates', () => {
    const cards = new MemCards();
    const p = new Planner(db, { type: 'pref', code: '12' }, settings, cards, 1);
    let now = Date.UTC(2026, 0, 1);
    const first = p.next(now)!;
    expect(first.kind).toBe('intro');
    // simulate the user answering everything correctly for a while
    let sawLocate = false;
    for (let i = 0; i < 120; i++) {
      const it = p.next(now);
      if (!it) {
        now += 60_000;
        continue;
      }
      if (it.kind === 'intro') {
        cards.answer(it.unit, 'recognize', 3, now);
      } else if (it.kind === 'locate') {
        const rec = cards.get(it.unit, 'recognize')!;
        expect(rec.state).toBe('review'); // never before recognition graduated
        if (!cards.get(it.unit, 'locate')) expect(it.guided).toBe(true);
        sawLocate = true;
        cards.answer(it.unit, 'locate', 3, now);
      } else cards.answer(it.unit, 'recognize', 3, now);
      p.noteAnswered();
      now += 45_000;
    }
    expect(sawLocate).toBe(true);
  });

  it('an incorrect answer brings the unit back sooner than a correct one', () => {
    const a = new MemCards(), b = new MemCards();
    const t = Date.UTC(2026, 0, 1);
    for (const c of [a, b]) {
      c.answer('12204', 'recognize', 3, t);
      c.answer('12204', 'recognize', 3, t + 600_000);
    }
    const due = a.get('12204', 'recognize')!.due;
    a.answer('12204', 'recognize', 1, due);
    b.answer('12204', 'recognize', 3, due);
    expect(a.get('12204', 'recognize')!.due).toBeLessThan(b.get('12204', 'recognize')!.due);
  });
});

describe('typed answers threshold', () => {
  it('switches per unit once recognition reaches the first green tier', () => {
    const cards = new MemCards();
    const p = new Planner(db, { type: 'pref', code: '12' }, settings, cards, 3);
    const t0 = Date.UTC(2026, 0, 1);
    cards.answer('12204', 'recognize', 3, t0);
    cards.answer('12204', 'recognize', 3, t0 + 600_000); // graduated, S ≈ 3 d
    expect(p.isTyped('12204', t0 + 700_000)).toBe(true === cards.get('12204', 'recognize')!.stability >= 3);
    cards.answer('12204', 'recognize', 3, cards.get('12204', 'recognize')!.due);
    const now = cards.get('12204', 'recognize')!.lastReview! + 1000;
    expect(p.isTyped('12204', now)).toBe(true); // stability ≥ 3 days → typed
    expect(p.isTyped('12203', now)).toBe(false); // other units unaffected
    cards.answer('12203', 'recognize', 3, t0);
    expect(p.isTyped('12203', now)).toBe(false); // still learning → multiple choice
  });
});

describe('distractors', () => {
  const p = new Planner(db, { type: 'japan' }, settings, new MemCards(), 7);
  it('four distinct options, one correct, no duplicate names, same prefecture preferred', () => {
    for (const code of ['12204', '01233', '07213', '21404', '14101', '13101', '47382', '01101']) {
      const opts = p.options(code);
      expect(opts).toHaveLength(4);
      expect(new Set(opts).size).toBe(4);
      expect(opts.filter((o) => o === code)).toHaveLength(1);
      const names = opts.map((o) => db.unit(o)!.fullName);
      expect(new Set(names).size).toBe(4);
      const t = db.unit(code)!;
      expect(opts.filter((o) => db.unit(o)!.pref === t.pref).length).toBeGreaterThanOrEqual(3);
      expect(opts).not.toContain(t.parent);
    }
  });
  it('ward options are wards of the same designated city', () => {
    const opts = p.options('01101');
    expect(opts.every((o) => db.unit(o)!.parent === '01100')).toBe(true);
  });
});

describe('random study', () => {
  it('only asks places studied at least once, from anywhere in Japan, and never introduces new ones', () => {
    const cards = new MemCards();
    const now = Date.now();
    const studied = ['13101', '27100', '01100', '47201'].filter((c) => db.unit(c));
    for (const c of studied) cards.answer(c, 'recognize', 3, now);
    const p = new Planner(db, { type: 'japan' }, settings, cards, 3);
    expect(p.studied().map((u) => u.code).sort()).toEqual([...studied].sort());
    const seen = new Set<string>();
    for (let i = 0; i < 60; i++) {
      const it = p.randomNext(now)!;
      expect(it.kind).toBe('recognize'); // no map skill practiced yet
      expect(studied).toContain(it.unit);
      seen.add(it.unit);
    }
    expect(seen.size).toBe(studied.length);
  });
  it('can keep to one prefecture, move away from it, or stay within the active prefectures', () => {
    const cards = new MemCards();
    const now = Date.now();
    const studied = ['13101', '13102', '27100', '01100', '47201'].filter((c) => db.unit(c));
    for (const c of studied) cards.answer(c, 'recognize', 3, now);
    const p = new Planner(db, { type: 'japan' }, settings, cards, 5);
    const pref = (c: string) => db.unit(c)!.pref;
    for (let i = 0; i < 20; i++) {
      expect(pref(p.randomNext(now, { stay: '13' })!.unit)).toBe('13');
      expect(pref(p.randomNext(now, { leave: '13' })!.unit)).not.toBe('13');
      expect(['27', '47']).toContain(pref(p.randomNext(now, { only: new Set(['27', '47']) })!.unit));
    }
    // nothing studied in the prefecture to keep to: anywhere instead
    expect(p.randomNext(now, { stay: '02' })).not.toBeNull();
  });
  it('asks only in the question formats left on', () => {
    const cards = new MemCards();
    const now = Date.now();
    const both = ['13101', '13102'].filter((c) => db.unit(c));
    const nameOnly = ['27100', '47201'].filter((c) => db.unit(c));
    for (const c of [...both, ...nameOnly]) cards.answer(c, 'recognize', 3, now);
    for (const c of both) cards.answer(c, 'locate', 3, now);
    const p = new Planner(db, { type: 'japan' }, settings, cards, 5);
    for (let i = 0; i < 30; i++) {
      const loc = p.randomNext(now, { formatsOff: new Set(['choice', 'typed']) })!;
      expect(loc.kind).toBe('locate');
      expect(both).toContain(loc.unit); // places without a map skill yet can't be asked this way
      const typed = p.randomNext(now, { formatsOff: new Set(['choice', 'locate']) })!;
      expect(typed.kind === 'recognize' && typed.typed).toBe(true);
      const choice = p.randomNext(now, { formatsOff: new Set(['typed', 'locate']) })!;
      expect(choice.kind === 'recognize' && !choice.typed).toBe(true);
    }
  });
  it('returns nothing when no place has been studied', () => {
    const p = new Planner(db, { type: 'japan' }, settings, new MemCards(), 3);
    expect(p.randomNext()).toBeNull();
  });
});
