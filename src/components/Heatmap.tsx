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

/**
 * Anki-style study calendar: one cell per day (columns = weeks, Sunday on top), coloured by the number of answers
 * that day. With `due`, the coming weeks are shown too: a day with reviews scheduled is a slightly darker grey than an
 * empty day (just whether there are any; hovering shows how many). Colours follow the chosen palette.
 */
export function Heatmap({ counts, due }: { counts: Map<string, number>; due?: Map<string, number> }) {
  const { settings } = useApp();
  const t = useT();
  const [hov, setHov] = useState<{ d: string; n: number; future: boolean; x: number; y: number } | null>(null);
  const ja = settings.lang === 'ja';
  const today = new Date();
  today.setHours(12, 0, 0, 0);
  const todayKey = localDate(today.getTime());
  const weeksBack = due ? 52 - FUTURE_WEEKS : 52;
  const start = new Date(today);
  start.setDate(start.getDate() - 7 * weeksBack - today.getDay()); // a Sunday
  const end = new Date(today);
  if (due) end.setDate(end.getDate() + 7 * FUTURE_WEEKS + (6 - today.getDay())); // through the Saturday
  const days: { d: string; n: number; future: boolean; col: number; row: number; month: number; date: number }[] = [];
  for (let i = 0, cur = new Date(start); cur <= end; i++, cur.setDate(cur.getDate() + 1)) {
    const d = localDate(cur.getTime());
    const future = d > todayKey;
    days.push({ d, n: future ? due?.get(d) ?? 0 : counts.get(d) ?? 0, future, col: Math.floor(i / 7), row: cur.getDay(), month: cur.getMonth(), date: cur.getDate() });
  }
  const past = days.filter((x) => !x.future);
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
  const monthNames = ja ? ['1月', '2月', '3月', '4月', '5月', '6月', '7月', '8月', '9月', '10月', '11月', '12月'] : ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const dayNames = ja ? ['', '月', '', '水', '', '金', ''] : ['', 'Mon', '', 'Wed', '', 'Fri', ''];
  return (
    <div className="heatmap" ref={wrap} style={vars}>
      <div className="heatmap-scroll">
        <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} onMouseLeave={() => setHov(null)}>
          {days
            .filter((x) => x.date <= 7 && x.row === 0 && x.col > 0)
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
          {days.map((x) => (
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
                setHov({ d: x.d, n: x.n, future: x.future, x: b.left - r.left + b.width / 2, y: b.top - r.top });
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
      <div className="heatmap-foot small">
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

/** Palette choice for the study calendar: a row of small swatches. */
export function HeatPalettePicker() {
  const { settings, setSettings } = useApp();
  const t = useT();
  return (
    <div className="heat-palettes" role="radiogroup" aria-label={t('heatPalette')}>
      {(Object.keys(HEAT_PALETTES) as HeatPalette[]).map((k) => (
        <button
          key={k}
          role="radio"
          aria-checked={settings.heatPalette === k}
          className={settings.heatPalette === k ? 'on' : ''}
          title={t(`pal_${k}` as any)}
          aria-label={t(`pal_${k}` as any)}
          style={{ background: HEAT_PALETTES[k][2] }}
          onClick={() => setSettings({ ...settings, heatPalette: k })}
        />
      ))}
    </div>
  );
}