// The study day. Daily limits, "today", the study calendar and statistics all count in study days, which start at a
// configurable hour in a configurable time zone (Settings → sync: e.g. JST, 4:00 — like Anki's "next day starts at").
// Default: the device's own time zone, starting at midnight.

let tz = ''; // IANA name ('' = this device's time zone)
let hour = 0; // 0–23
let fmt: Intl.DateTimeFormat | null = null;

/** Apply the user's day settings (called whenever settings load or change). */
export function setDayConfig(timeZone: string, startHour: number): void {
  const h = Number.isFinite(startHour) ? Math.min(23, Math.max(0, Math.floor(startHour))) : 0;
  if (timeZone === tz && h === hour) return;
  hour = h;
  tz = timeZone && isTimeZone(timeZone) ? timeZone : '';
  fmt = tz ? new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }) : null;
}

export function isTimeZone(z: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: z });
    return true;
  } catch {
    return false;
  }
}

/** The device's own IANA time zone (e.g. "Asia/Tokyo"). */
export const deviceTimeZone = (): string => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

/** Calendar date YYYY-MM-DD in this device's time zone, midnight to midnight (used for cloud storage keys). */
export function calendarDate(ts: number): string {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** The study day (YYYY-MM-DD) a moment belongs to. */
export function studyDay(ts: number): string {
  const t = ts - hour * 3_600_000;
  return fmt ? fmt.format(t) : calendarDate(t);
}

/** When the current study day ends (the next daily reset), epoch ms. */
export function nextDayStart(now = Date.now()): number {
  const today = studyDay(now);
  // whole hours first (a day is at most 25 h), then bisect to the exact moment
  let t = now;
  for (let i = 0; i < 26 && studyDay(t + 3_600_000) === today; i++) t += 3_600_000;
  let lo = t, hi = t + 3_600_000; // studyDay(lo) === today, studyDay(hi) !== today
  while (hi - lo > 1) {
    const mid = lo + Math.floor((hi - lo) / 2);
    if (studyDay(mid) === today) lo = mid;
    else hi = mid;
  }
  return hi;
}

/** The current day settings (for display). */
export const dayConfig = () => ({ timeZone: tz, startHour: hour });
