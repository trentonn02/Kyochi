import { useEffect, useRef, useState } from 'react';
import { useApp, useT } from '../app/context';
import { localDate } from '../srs/progress';
import { HEAT_PALETTES, type HeatPalette } from '../settings/settings';

/** Width of an element in CSS px (re-measured on resize). */
export function useWidth<T extends HTMLElement>(): [React.RefObject<T>, number] {
  const ref = useRef<T>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.round(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

/** weeks of the future shown when due counts are given */
const FUTURE_WEEKS = 8;

// calendar arithmetic on plain dates (UTC noon, so no time zone or daylight-saving shift can move a day)
const keyToDate = (k: string) => new Date(`${k}T12:00:00Z`);
const dateToKey = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (d: Date, n: number) => new Date(d.getTime() + n * 86_400_000);

/**
 * Anki-style study calendar: one cell per day (columns = weeks, Sunday on top), colored by the number of answers
 * that day. With `due`, the coming weeks are shown too: a day with reviews scheduled is a slightly darker gray than an
 * empty day (just whether there are any; hovering shows how many). Colors follow the chosen palette.
 */
export function Heatmap({ counts, due, center = false }: { counts: Map<string, number>; due?: Map<string, number>; center?: boolean }) {
  const { settings } = useApp();
  const t = useT();
  const [hov, setHov] = useState<{ d: string; n: number; future: boolean; x: number; y: number } | null>(null);
  const ja = settings.lang === 'ja';
  // days are study days (time zone + start hour, see day.ts); the calendar itself is laid out on plain dates
  const todayKey = localDate(Date.now());
  const today = keyToDate(todayKey);
  // the calendar starts with the week of the first answer (at most a year back)
  let first = todayKey;
  for (const [d, n] of counts) if (n > 0 && d < first) first = d;
  const weeksBack = due ? 52 - FUTURE_WEEKS : 52;
  const earliest = addDays(today, -7 * weeksBack - today.getUTCDay());
  const firstDate = keyToDate(first);
  const start = firstDate > earliest ? addDays(firstDate, -firstDate.getUTCDay()) : earliest; // a Sunday
  const startKey = dateToKey(firstDate > earliest ? firstDate : earliest); // counting starts here
  const end = due ? addDays(today, 7 * FUTURE_WEEKS + (6 - today.getUTCDay())) : today; // through the Saturday
  const days: { d: string; n: number; future: boolean; before: boolean; col: number; row: number; month: number; date: number }[] = [];
  for (let i = 0, cur = start; cur <= end; i++, cur = addDays(cur, 1)) {
    const d = dateToKey(cur);
    const future = d > todayKey;
    days.push({ d, n: future ? due?.get(d) ?? 0 : counts.get(d) ?? 0, future, before: d < startKey, col: Math.floor(i / 7), row: cur.getUTCDay(), month: cur.getUTCMonth(), date: cur.getUTCDate() });
  }
  // "days studied" and streaks count from the first answer on
  const past = days.filter((x) => !x.future && !x.before);
  const studied = past.filter((x) => x.n > 0);
  const max = Math.max(1, ...past.map((x) => x.n));
  // 4 intensity steps scaled to this learner's busiest day
  const shade = (n: number) => (n === 0 ? 0 : n <= max * 0.25 ? 1 : n <= max * 0.5 ? 2 : n <= max * 0.75 ? 3 : 4);
  const pal = HEAT_PALETTES[settings.heatPalette] ?? HEAT_PALETTES.green;
  const vars = { '--heat-1': pal[0], '--heat-2': pal[1], '--heat-3': pal[2], '--heat-4': pal[3] } as React.CSSProperties;
  const fills = ['var(--heat-0)', 'var(--heat-1)', 'var(--heat-2)', 'var(--heat-3)', 'var(--heat-4)'];
  // streaks (a day with no answers yet today doesn't break the current streak)
  let best = 0, run = 0;
  for (const x of past) {
    run = x.n > 0 ? run + 1 : 0;
    best = Math.max(best, run);
  }
  let now = 0;
  for (let i = past.length - 1; i >= 0; i--) {
    if (past[i].n > 0) now++;
    else if (i === past.length - 1) continue;
    else break;
  }
  // compact: cells sized so the whole range fits the panel width, between 6 and 13 px per day
  const [wrap, width] = useWidth<HTMLDivElement>();
  const L = 24, T = 16;
  const cols = days[days.length - 1].col + 1;
  const C = Math.max(6, Math.min(13, Math.floor(((width || 400) - L) / cols)));
  const G = Math.max(2, Math.round(C * 0.18));
  const W = L + cols * C, H = T + 7 * C;
  // the grid is centered: the text above and below it (panel title, totals, palette box) lines up with the squares,
  // not with the panel's edges — insets are published as CSS variables on the surrounding panel
  const side = Math.max(0, ((width || W) - W) / 2);
  const insetL = Math.round(side + L), insetR = Math.round(side + G);
  useEffect(() => {
    const panel = wrap.current?.closest('.panel, .lobby-heatmap') as HTMLElement | null;
    if (!panel) return;
    panel.classList.add('heat-aligned');
    panel.style.setProperty('--heat-l', `${insetL}px`);
    panel.style.setProperty('--heat-r', `${insetR}px`);
    return () => {
      panel.classList.remove('heat-aligned');
      panel.style.removeProperty('--heat-l');
      panel.style.removeProperty('--heat-r');
    };
  }, [insetL, insetR, wrap]);
  const monthNames = ja ? ['1月', '2月', '3月', '4月', '5月', '6月', '7月', '8月', '9月', '10月', '11月', '12月'] : ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const dayNames = ja ? ['', '月', '', '水', '', '金', ''] : ['', 'Mon', '', 'Wed', '', 'Fri', ''];
  return (
    <div className="heatmap" ref={wrap} style={vars}>
      <div className="heatmap-scroll">
        <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} onMouseLeave={() => setHov(null)}>
          {days
            // month names over each month's first week (and over the first column when it starts mid-month)
            .filter((x) => x.row === 0 && (x.col > 0 ? x.date <= 7 : x.date <= 21))
            .map((x) => (
              <text key={'m' + x.d} x={L + x.col * C} y={T - 6} className="tick">
                {monthNames[x.month]}
              </text>
            ))}
          {dayNames.map((n, r) =>
            n ? (
              <text key={'d' + r} x={0} y={T + r * C + (C - G) / 2 + 3.5} className="tick">
                {n}
              </text>
            ) : null
          )}
          {days.filter((x) => !x.before).map((x) => (
            <rect
              key={x.d}
              x={L + x.col * C}
              y={T + x.row * C}
              width={C - G}
              height={C - G}
              rx={Math.max(2, C * 0.16)}
              fill={x.future ? (x.n > 0 ? 'var(--heat-due)' : fills[0]) : fills[shade(x.n)]}
              className={x.d === todayKey ? 'today' : x.future ? 'future' : ''}
              onMouseEnter={(e) => {
                const r = (e.currentTarget.ownerSVGElement as SVGSVGElement).getBoundingClientRect();
                const b = e.currentTarget.getBoundingClientRect();
                const k = r.width / W || 1; // screen px per layout px (the study tab is shown zoomed)
                setHov({ d: x.d, n: x.n, future: x.future, x: (b.left - r.left + b.width / 2) / k, y: (b.top - r.top) / k });
              }}
            />
          ))}
        </svg>
        {hov && (
          // near the edges the tip grows inward, so it never sticks out of the panel (no scroll bar)
          <div className={`heatmap-tip${hov.x < 90 ? ' left' : hov.x > W - 90 ? ' right' : ''}`} style={{ left: hov.x, top: hov.y }}>
            {t(hov.future ? 'hmDueTip' : 'hmTip', { d: hov.d.replace(/-/g, '/'), n: hov.n })}
          </div>
        )}
      </div>
      <div className="heatmap-foot small" style={center ? undefined : { paddingLeft: insetL, paddingRight: insetR }}>
        <span>{t('daysStudied', { n: studied.length, of: past.length, pct: `${Math.round((studied.length / past.length) * 100)}%` })}</span>
        <span>{t('streakNow', { n: now })}</span>
        <span>{t('streakBest', { n: best })}</span>
        <span className="heatmap-legend">
          {t('heatmapLess')}
          {fills.map((f, i) => (
            <i key={i} style={{ background: f }} />
          ))}
          {t('heatmapMore')}
        </span>
      </div>
    </div>
  );
}

const Swatch = ({ k }: { k: HeatPalette }) => (
  <span className="heat-swatch" aria-hidden>
    {HEAT_PALETTES[k].map((c, i) => (
      <i key={i} style={{ background: c }} />
    ))}
  </span>
);

/** Palette choice for the study calendar: a box showing the current colors; clicking it opens the list. */
export function HeatPalettePicker() {
  const { settings, setSettings } = useApp();
  const t = useT();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const cur = (settings.heatPalette in HEAT_PALETTES ? settings.heatPalette : 'green') as HeatPalette;
  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('keydown', close);
    };
  }, [open]);
  return (
    <div className="heat-pick" ref={ref}>
      <button className="heat-pick-btn" aria-haspopup="listbox" aria-expanded={open} title={t('heatPalette')} onClick={() => setOpen((o) => !o)}>
        <Swatch k={cur} />
        <span>{t(`pal_${cur}` as any)}</span>
        <span className="caret" aria-hidden>▾</span>
      </button>
      {open && (
        <ul className="heat-pick-list" role="listbox" aria-label={t('heatPalette')}>
          {(Object.keys(HEAT_PALETTES) as HeatPalette[]).map((k) => (
            <li key={k}>
              <button
                role="option"
                aria-selected={k === cur}
                className={k === cur ? 'on' : ''}
                onClick={() => {
                  setSettings({ ...settings, heatPalette: k });
                  setOpen(false);
                }}
              >
                <Swatch k={k} />
                <span>{t(`pal_${k}` as any)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}