// Time spent in the study (review) screen, per local day and prefecture.
//
// Stored in 'meta' records, so it is included in Export/Import and in the desktop progress file:
//   "studyTime"        { "YYYY-MM-DD": { "13": ms, ... } }   — time studied on THIS device
//   "studyTime:others" { deviceId: StudyTime }                 — other devices' time (from cloud sync)
// Readers get the sum of both. Each device only ever writes its own part, so syncing never double-counts.
// The session adds time with addStudyTime(); writes are batched (at most every 20 s, and on flush()).
import { getMeta, setMeta } from '../storage/store';
import { localDate } from '../srs/progress';

export type StudyTime = Record<string, Record<string, number>>;
const KEY = 'studyTime';
export const OTHERS_KEY = 'studyTime:others';

let own: StudyTime | null = null;
let others: Record<string, StudyTime> = {};
let data: StudyTime | null = null; // own + others
let loading: Promise<StudyTime> | null = null;
let pending: { pref: string; ms: number; ts: number }[] = [];
let timer: number | undefined;
const subs = new Set<() => void>();

const isObj = (v: unknown): v is Record<string, any> => !!v && typeof v === 'object';

function combine(): StudyTime {
  const out: StudyTime = {};
  for (const part of [own ?? {}, ...Object.values(others)])
    for (const [day, byPref] of Object.entries(part)) {
      const d = (out[day] ??= {});
      for (const [p, ms] of Object.entries(byPref)) d[p] = (d[p] ?? 0) + ms;
    }
  return out;
}

export function loadStudyTime(): Promise<StudyTime> {
  if (data) return Promise.resolve(data);
  loading ??= Promise.all([getMeta<StudyTime>(KEY), getMeta<Record<string, StudyTime>>(OTHERS_KEY)]).then(([v, o]) => {
    own = isObj(v) ? v : {};
    others = isObj(o) ? o : {};
    data = combine();
    return data;
  });
  return loading;
}

/** This device's own record (what sync uploads). Saves pending time first. */
export async function ownStudyTime(): Promise<StudyTime> {
  await flushStudyTime();
  await loadStudyTime();
  return own ?? {};
}

/** Replace the other devices' records (cloud sync). */
export async function setOtherStudyTime(o: Record<string, StudyTime>): Promise<void> {
  await loadStudyTime();
  others = o;
  await setMeta(OTHERS_KEY, o);
  data = combine();
  subs.forEach((f) => f());
}

/** Reset the cache (after Import / erase, the stored value changes underneath us). */
export function reloadStudyTime(): void {
  data = null;
  own = null;
  others = {};
  loading = null;
  subs.forEach((f) => f());
}

export function subscribeStudyTime(f: () => void): () => void {
  subs.add(f);
  return () => void subs.delete(f);
}

export function addStudyTime(pref: string, ms: number, ts = Date.now()): void {
  if (!(ms > 0) || !pref) return;
  pending.push({ pref, ms, ts });
  if (timer === undefined) timer = window.setTimeout(() => void flushStudyTime(), 20_000);
}

export async function flushStudyTime(): Promise<void> {
  clearTimeout(timer);
  timer = undefined;
  if (!pending.length) return;
  const batch = pending;
  pending = [];
  await loadStudyTime();
  const d = (own ??= {});
  for (const { pref, ms, ts } of batch) {
    const day = (d[localDate(ts)] ??= {});
    day[pref] = Math.round((day[pref] ?? 0) + ms);
  }
  data = combine();
  await setMeta(KEY, d);
  subs.forEach((f) => f());
}

/** Total ms for the given prefectures on days >= fromDate (YYYY-MM-DD; '' = all time). Includes unsaved time. */
export function totalStudyTime(d: StudyTime, prefs: Set<string>, fromDate = ''): number {
  let sum = 0;
  for (const [day, byPref] of Object.entries(d)) {
    if (day < fromDate) continue;
    for (const [p, ms] of Object.entries(byPref)) if (prefs.has(p)) sum += ms;
  }
  for (const x of pending) if (prefs.has(x.pref) && localDate(x.ts) >= fromDate) sum += x.ms;
  return sum;
}

/** ms per day for the given prefectures. */
export function studyTimeByDay(d: StudyTime, prefs: Set<string>): Map<string, number> {
  const m = new Map<string, number>();
  for (const [day, byPref] of Object.entries(d)) {
    let s = 0;
    for (const [p, ms] of Object.entries(byPref)) if (prefs.has(p)) s += ms;
    if (s) m.set(day, s);
  }
  for (const x of pending) if (prefs.has(x.pref)) m.set(localDate(x.ts), (m.get(localDate(x.ts)) ?? 0) + x.ms);
  return m;
}

/** "1時間 23分" / "1 h 23 min"; under a minute → "<1分" / "<1 min". */
export function formatDuration(ms: number, lang: 'ja' | 'en'): string {
  const min = Math.floor(ms / 60_000);
  if (min < 1) return ms > 0 ? (lang === 'ja' ? '1分未満' : '<1 min') : lang === 'ja' ? '0分' : '0 min';
  const h = Math.floor(min / 60), m = min % 60;
  if (lang === 'ja') return h ? `${h}時間${m ? ` ${m}分` : ''}` : `${m}分`;
  return h ? `${h} h${m ? ` ${m} min` : ''}` : `${m} min`;
}
