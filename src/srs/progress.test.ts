import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { ProgressStore } from './progress';
import { DEFAULT_OPTIONS } from './scheduler';
import { getAllCards, getAllLogs, getMeta, UNDONE_LOGS_KEY } from '../storage/store';
import { cardTime } from '../sync/merge';
import type { ReviewLog } from './types';

const META = { responseMs: 1200, scope: 'pref:13' };
const DAY = 86_400_000;

describe('undoing an answer', () => {
  it('restores the card exactly, removes the log entry and remembers it for sync', async () => {
    const p = new ProgressStore();
    await p.load();
    const t0 = Date.UTC(2026, 0, 1);
    await p.ensureCard('13101', 'recognize', t0);
    await p.answer('13101', 'recognize', 3, META, DEFAULT_OPTIONS, t0 + 1000);
    await p.answer('13101', 'recognize', 3, META, DEFAULT_OPTIONS, t0 + 2 * DAY);
    const before = { ...p.get('13101', 'recognize')! };
    const logsBefore = (await getAllLogs()).length;

    // a misclick: wrong answer, then undo
    await p.answer('13101', 'recognize', 1, META, DEFAULT_OPTIONS, t0 + 5 * DAY);
    expect(p.get('13101', 'recognize')!.incorrect).toBe(1);
    expect(p.canUndo('13101', 'recognize')).toBe(true);
    expect(p.canUndo('13101', 'locate')).toBe(false);
    const undoAt = t0 + 5 * DAY + 3000;
    expect(await p.undoLast(undoAt)).toBe(true);

    const after = p.get('13101', 'recognize')!;
    expect({ ...after, updatedAt: undefined }).toEqual({ ...before, updatedAt: undefined });
    expect(after.updatedAt).toBe(undoAt);
    expect(cardTime(after)).toBe(undoAt); // sync sees the restored card as the newest version
    expect((await getAllCards()).find((c) => c.id === after.id)).toEqual(after);
    expect((await getAllLogs()).length).toBe(logsBefore);
    const undone = (await getMeta<ReviewLog[]>(UNDONE_LOGS_KEY)) ?? [];
    expect(undone.map((l) => [l.cardId, l.ts, l.grade])).toEqual([['13101|recognize', t0 + 5 * DAY, 1]]);
    expect(undone[0].id).toBeUndefined();

    // only once
    expect(p.canUndo('13101', 'recognize')).toBe(false);
    expect(await p.undoLast()).toBe(false);
  });
});
