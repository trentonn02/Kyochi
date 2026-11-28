import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useApp, useT, useProgressVersion } from '../app/context';
import type { Category, Scope } from '../data/types';
import { loadNational, loadPrefsGeometry, type UnitGeometry } from '../data/geometry';
import { CanvasMap } from '../components/CanvasMap';
import { AtlasMap } from '../components/AtlasMap';
import { ScopePicker } from '../components/ScopePicker';
import { UnitInfo } from '../components/UnitInfo';
import { UnitTooltip } from './PrefectureView';
import { LEVEL_COLORS } from '../srs/mastery';
import { play } from '../sound/sound';
import {
  activitySeries,
  difficultyFromLogs,
  filteredUnits,
  logsInPeriod,
  mostReviewedFromLogs,
  periodStart,
  periodSummary,
  prefRanking,
  regionRanking,
  reviewsByDay,
  summarize,
  type ActivityBucket,
  type CatFilter,
  type Period,
  type Ranked,
} from '../stats/stats';
import { flushStudyTime, formatDuration, loadStudyTime, studyTimeByDay, subscribeStudyTime, totalStudyTime, type StudyTime } from '../stats/studyTime';
import { localDate } from '../srs/progress';
import type { ReviewLog } from '../srs/types';
import type { Snapshot } from '../storage/store';

const ALL_CATS: CatFilter = { city: true, town: true, village: true, specialWard: true, cityWard: true };
const EXCLUDED_FILL = '#ece8df';

export function StatsView() {
  const { db, progress, settings, setSettings } = useApp();
  const t = useT();
  const version = useProgressVersion();
  const [scope, setScope] = useState<Scope>({ type: 'japan' });
  const [cats, setCats] = useState<CatFilter>(ALL_CATS);
  const [national, setNational] = useState<UnitGeometry | null>(null);
  const [detail, setDetail] = useState<UnitGeometry | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [hover, setHover] = useState<{ code: string; x: number; y: number } | null>(null);
  const [logs, setLogs] = useState<ReviewLog[]>([]);
  const [snaps, setSnaps] = useState<Snapshot[]>([]);
  const [period, setPeriod] = useState<Period>('30d');
  const [mapFull, setMapFull] = useState(false);
  useEffect(() => {
    if (!mapFull) return;
    const on = (e: KeyboardEvent) => e.key === 'Escape' && setMapFull(false);
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, [mapFull]);
  const [actView, setActView] = useState<'heatmap' | 'bars'>(() => {
    try {
      return localStorage.getItem('kyouchi.actView') === 'bars' ? 'bars' : 'heatmap';
    } catch {
      return 'heatmap';
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem('kyouchi.actView', actView);
    } catch {
      /* ignore */
    }
  }, [actView]);
  const [time, setTime] = useState<StudyTime>({});
  const [timeVer, setTimeVer] = useState(0);
  useEffect(() => {
    void flushStudyTime().then(loadStudyTime).then((d) => setTime({ ...d }));
    return subscribeStudyTime(() => {
      setTimeVer((v) => v + 1);
      void loadStudyTime().then((d) => setTime({ ...d }));
    });
  }, []);

  useEffect(() => {
    loadNational(db).then(setNational);
  }, [db]);
  const prefCodes = useMemo(() => db.prefsOfScope(scope), [db, scope]);
  useEffect(() => {
    if (scope.type === 'japan') return setDetail(null);
    let alive = true;
    setDetail(null);
    loadPrefsGeometry(db, prefCodes).then((g) => alive && setDetail(g));
    return () => {
      alive = false;
    };
  }, [db, scope, prefCodes]);
  useEffect(() => {
    progress.logs().then(setLogs);
    progress.snapshots().then(setSnaps);
  }, [progress, version]);

  const units = useMemo(() => filteredUnits(db, prefCodes, cats), [db, prefCodes, cats]);
  const unitSet = useMemo(() => new Set(units.map((u) => u.code)), [units]);
  const summary = useMemo(() => summarize(units, progress), [units, progress, version]); // eslint-disable-line react-hooks/exhaustive-deps

  /** colour of a drawn map code: its own level, or its designated city's level when only 市 are shown */
  const fill = useCallback(
    (code: string) => {
      const u = db.unit(code);
      if (!u || u.kind === 'unassigned' || u.northern) return EXCLUDED_FILL;
      if (unitSet.has(code)) return LEVEL_COLORS[progress.level(code)];
      if (u.parent && unitSet.has(u.parent)) return LEVEL_COLORS[progress.level(u.parent)];
      return EXCLUDED_FILL;
    },
    [db, unitSet, progress, version] // eslint-disable-line react-hooks/exhaustive-deps
  );
  const resolve = useCallback(
    (code: string) => {
      const u = db.unit(code);
      if (!u || u.kind === 'unassigned') return null;
      if (!unitSet.has(code) && u.parent && unitSet.has(u.parent)) return u.parent;
      return code;
    },
    [db, unitSet]
  );
  const expand = useCallback((e: string) => db.drawnCodes(e), [db]);

  const prefRankAll = useMemo(() => prefRanking(db, cats, progress), [db, cats, progress, version]); // eslint-disable-line react-hooks/exhaustive-deps
  const prefRank = useMemo(() => prefRankAll.filter((r) => prefCodes.includes(r.id)), [prefRankAll, prefCodes]);
  // "actively studying" prefectures (shown on the study screen)
  const isActive = (c: string) => settings.activePrefs.includes(c);
  const toggleActive = (c: string) => {
    play('tap');
    setSettings({ ...settings, activePrefs: isActive(c) ? settings.activePrefs.filter((x) => x !== c) : [...settings.activePrefs, c] });
  };
  const best = [...prefRank].filter((r) => r.score > 0).sort((a, b) => b.score - a.score).slice(0, 5);
  const worst = [...prefRank].sort((a, b) => a.score - b.score).slice(0, 5);
  const regions = useMemo(() => regionRanking(db, cats, progress), [db, cats, progress, version]); // eslint-disable-line react-hooks/exhaustive-deps
  // review-based figures follow the selected period
  const from = periodStart(period);
  const prefSet = useMemo(() => new Set(prefCodes), [prefCodes]);
  const plogs = useMemo(() => logsInPeriod(logs, unitSet, from), [logs, unitSet, from]);
  const ps = useMemo(() => periodSummary(plogs), [plogs]);
  const timeByDay = useMemo(() => studyTimeByDay(time, prefSet), [time, prefSet, timeVer]); // eslint-disable-line react-hooks/exhaustive-deps
  const timeTotal = useMemo(() => totalStudyTime(time, prefSet, from), [time, prefSet, from, timeVer]); // eslint-disable-line react-hooks/exhaustive-deps
  const difficult = useMemo(() => difficultyFromLogs(db, plogs).filter((r) => prefCodes.includes(r.id)).slice(0, 5), [db, plogs, prefCodes]);
  const reviewed = useMemo(() => mostReviewedFromLogs(plogs, 8), [plogs]);
  const activity = useMemo(() => activitySeries(plogs, period, timeByDay), [plogs, period, timeByDay]);
  const heat = useMemo(() => reviewsByDay(logs, unitSet), [logs, unitSet]);

  const ja = settings.lang === 'ja';
  const prefName = (c: string) => (ja ? db.pref(c)!.name : db.pref(c)!.en);
  const unitName = (c: string) => {
    const u = db.unit(c)!;
    return ja ? u.fullName : `${u.en ?? u.name}${u.parent ? ' (' + (db.unit(u.parent)!.en ?? '') + ')' : ''}`;
  };
  const su = selected ? db.unit(selected) : null;
  useEffect(() => {
    if (selected) play('select');
  }, [selected]);
  const hu = hover ? db.unit(hover.code) : null;
  const catKeys: Category[] = ['city', 'town', 'village', 'specialWard', 'cityWard'];

  // the map section (also shown full-window in an overlay when the fullscreen button is pressed)
  const mapSection = (
        <section className="stats-map-wrap">
          <div className="stats-map">
            <button className="map-fullscreen" onClick={() => setMapFull(!mapFull)} title={mapFull ? t('exitFullscreen') : t('fullscreen')} aria-label={mapFull ? t('exitFullscreen') : t('fullscreen')}>
              {mapFull ? (
                <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden>
                  <path d="M6 2v4H2M10 2v4h4M6 14v-4H2M10 14v-4h4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              ) : (
                <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden>
                  <path d="M2 6V2h4M14 6V2h-4M2 10v4h4M14 10v4h-4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              )}
            </button>
            {scope.type === 'japan' ? (
              national ? (
                <CanvasMap units={national.units} prefs={national.prefs} fill={fill} resolve={resolve} expand={expand} selected={selected} version={version + units.length}
                  onHover={(c, p) => setHover(c && p ? { code: c, x: p.x, y: p.y } : null)} onSelect={setSelected} />
              ) : <div className="map-loading">{t('loading')}</div>
            ) : detail ? (
              <AtlasMap key={prefCodes.join()} geometry={detail} prefCodes={prefCodes} fill={fill} resolve={resolve}
                highlights={selected ? [{ code: selected, kind: 'selected' }] : []}
                onHover={(c, p) => setHover(c && p ? { code: c, x: p.x, y: p.y } : null)} onSelect={setSelected} labels="none" showWardBoundaries />
            ) : <div className="map-loading">{t('loading')}</div>}
            <Legend />
          </div>
          {hu && hover && (
            <div className="tooltip-wrap">
              <UnitTooltip unit={hu} x={hover.x} y={hover.y} />
              <div className="tooltip" style={{ left: Math.min(hover.x + 16, window.innerWidth - 300), top: hover.y + 104, minWidth: 0 }}>
                <span className="swatch" style={{ background: LEVEL_COLORS[progress.level(hu.code)] }} /> {t(`level${progress.level(hu.code)}` as any)}
              </div>
            </div>
          )}
        </section>
  );

  return (
    <div className="stats-view enter">
      <div className="stats-filters">
        <ScopePicker scope={scope} onChange={(s) => { setScope(s); setSelected(null); }} />
        {scope.type === 'pref' && (
          <button className={`active-toggle ${isActive(scope.code) ? 'on' : ''}`} onClick={() => toggleActive(scope.code)} aria-pressed={isActive(scope.code)}>
            <span aria-hidden>{isActive(scope.code) ? '★' : '☆'}</span> {isActive(scope.code) ? t('activeMarked') : t('activeMark')}
          </button>
        )}
        <div className="period-filter">
          <span className="label-small">{t('period')}</span>
          <div className="seg">
            {(['30d', '12m', 'all'] as Period[]).map((p) => (
              <button key={p} className={period === p ? 'on' : ''} onClick={() => setPeriod(p)}>
                {t(`p${p}` as any)}
              </button>
            ))}
          </div>
        </div>
        <div className="cat-filter">
          <span className="label-small">{t('filter')}</span>
          {catKeys.map((k) => (
            <label key={k} className={`check ${cats[k] ? 'on' : ''}`}>
              <input type="checkbox" checked={cats[k]} onChange={(e) => setCats({ ...cats, [k]: e.target.checked })} />
              {t(`cat_${k}` as any)}
            </label>
          ))}
        </div>
      </div>

      <div className="stats-dash">
        {mapFull ? <section className="stats-map-wrap" /> : mapSection}
        {mapFull && createPortal(<div className="stats-map-overlay">{mapSection}</div>, document.body)}

        <aside className="stats-side">
          {su ? (
            <UnitInfo unit={su} onClose={() => setSelected(null)} onSelect={setSelected} compact />
          ) : (
            <>
              <div className="kpis">
                <Kpi n={`${Math.round(summary.masteryPct * 100)}%`} label={t('masteryPct')} big />
                <Kpi n={summary.introduced} of={summary.total} label={t('introduced')} />
                <Kpi n={summary.familiar} of={summary.total} label={t('familiar')} />
                <Kpi n={summary.mastered} of={summary.total} label={t('mastered')} />
                <Kpi n={summary.due} label={t('workload')} />
              </div>
              <LevelBar levels={summary.levels} total={summary.total} />
              <p className="muted small">{ja ? '「長期記憶」は、二つの方向の両方で記憶の安定度が30日以上かつ現在の想起確率が85%以上の区域です。一度の正解では到達しません。' : '“Mastered” requires memory stability ≥ 30 days in BOTH directions and current recall ≥ 85% — never a single correct answer.'}</p>
              <div className="kpi-period-head label-small">
                {t(`p${period}` as any)}
                {scope.type === 'pref' ? ` · ${prefName(scope.code)}` : scope.type === 'region' ? ` · ${ja ? db.region(scope.id)!.name : db.region(scope.id)!.en}` : ja ? ' · 全国' : ' · All of Japan'}
              </div>
              <div className="kpis">
                <Kpi n={formatDuration(timeTotal, settings.lang)} label={t('timeSpent')} big />
                <Kpi n={ps.accuracy == null ? '—' : `${Math.round(ps.accuracy * 100)}%`} label={t('accuracy')} />
                <Kpi n={ps.reviews} label={t('reviewsCount')} />
              </div>
            </>
          )}
        </aside>

        <Panel
          className="dash-activity"
          title={actView === 'heatmap' ? t('heatmap') : `${period === '30d' ? t('dailyActivity') : t('monthlyActivity')} · ${t(`p${period}` as any)}`}
          actions={
            <div className="seg small act-switch" role="tablist">
              <button className={actView === 'heatmap' ? 'on' : ''} onClick={() => setActView('heatmap')} title={t('heatmap')} aria-label={t('heatmap')}>
                <HeatIcon />
              </button>
              <button className={actView === 'bars' ? 'on' : ''} onClick={() => setActView('bars')} title={t('dailyActivity')} aria-label={t('dailyActivity')}>
                <BarsIcon />
              </button>
            </div>
          }
        >
          {actView === 'heatmap' ? <Heatmap counts={heat} /> : <ActivityChart data={activity} daily={period === '30d'} />}
        </Panel>

        <div className="stats-panels">
        <Panel title={t('activePrefs')} className="active-panel">
          {settings.activePrefs.length === 0 ? (
            <p className="muted small">{t('activeNoneStats')}</p>
          ) : (
            <ol className="rank">
              {settings.activePrefs.filter((c) => db.pref(c)).map((c) => {
                const r = prefRankAll.find((x) => x.id === c);
                return (
                  <li key={c} className="click" onClick={() => setScope({ type: 'pref', code: c })}>
                    <span className="rank-name">★ {prefName(c)}</span>
                    <span className="rank-bar"><span style={{ width: `${(r?.score ?? 0) * 100}%` }} /></span>
                    <span className="rank-val">
                      {Math.round((r?.score ?? 0) * 100)}%
                      <button className="mini" title={t('presetDelete')} aria-label={t('presetDelete')} onClick={(e) => (e.stopPropagation(), toggleActive(c))}>
                        ×
                      </button>
                    </span>
                  </li>
                );
              })}
            </ol>
          )}
          <select className="select small" value="" onChange={(e) => e.target.value && toggleActive(e.target.value)}>
            <option value="">{t('activeAdd')}</option>
            {db.regions.map((rg) => (
              <optgroup key={rg.id} label={ja ? rg.name : rg.en}>
                {rg.prefs.filter((c) => !settings.activePrefs.includes(c)).map((c) => (
                  <option key={c} value={c}>
                    {prefName(c)}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </Panel>
        <Panel title={t('history')}>
          <HistoryChart snaps={snaps} />
        </Panel>
        {scope.type === 'japan' && (
          <Panel title={t('rankRegions')}>
            <RankList items={regions} name={(id) => (ja ? db.region(id)!.name : db.region(id)!.en)} pct />
          </Panel>
        )}
        {prefCodes.length > 1 && (
          <>
            <Panel title={t('rankBestPrefs')}>
              <RankList items={best} name={prefName} pct onClick={(id) => setScope({ type: 'pref', code: id })} />
            </Panel>
            <Panel title={t('rankWorstPrefs')}>
              <RankList items={worst} name={prefName} pct onClick={(id) => setScope({ type: 'pref', code: id })} />
            </Panel>
          </>
        )}
        <Panel title={t('rankDifficult')}>
          <RankList items={difficult} name={prefName} detailLabel={ja ? '誤答率' : 'errors'} />
        </Panel>
        <Panel title={t('rankReviewed')}>
          <RankList items={reviewed} name={unitName} detailLabel={ja ? '正答率 · 回答数' : 'accuracy · answers'} onClick={setSelected} />
        </Panel>
        </div>
      </div>
    </div>
  );
}

function Kpi({ n, of, label, big }: { n: number | string; of?: number; label: string; big?: boolean }) {
  return (
    <div className={`kpi ${big ? 'big' : ''}`}>
      <div className="kpi-n">
        {typeof n === 'number' ? n.toLocaleString() : n}
        {of != null && <span className="kpi-of"> / {of.toLocaleString()}</span>}
      </div>
      <div className="kpi-l">{label}</div>
    </div>
  );
}

function LevelBar({ levels, total }: { levels: number[]; total: number }) {
  const t = useT();
  return (
    <div className="level-bar" role="img" aria-label="distribution">
      {levels.map((n, i) =>
        n ? <span key={i} style={{ flex: n, background: LEVEL_COLORS[i] }} title={`${t(`level${i}` as any)}: ${n} / ${total}`} /> : null
      )}
    </div>
  );
}

function Legend() {
  const t = useT();
  return (
    <div className="map-legend">
      {LEVEL_COLORS.map((c, i) => (
        <span key={i}>
          <i style={{ background: c }} />
          {t(`level${i}` as any)}
        </span>
      ))}
    </div>
  );
}

function HeatIcon() {
  return (
    <svg width="16" height="12" viewBox="0 0 16 12" aria-hidden>
      {[0, 1, 2, 3].map((c) => [0, 1, 2].map((r) => <rect key={`${c}${r}`} x={c * 4} y={r * 4} width="3" height="3" rx="0.6" fill="currentColor" opacity={[0.35, 0.7, 1, 0.5][(c + r) % 4]} />))}
    </svg>
  );
}
function BarsIcon() {
  return (
    <svg width="16" height="12" viewBox="0 0 16 12" aria-hidden>
      {[5, 9, 3, 11, 7].map((h, i) => <rect key={i} x={i * 3.2} y={12 - h} width="2.4" height={h} rx="0.5" fill="currentColor" />)}
    </svg>
  );
}

/** Width of an element in CSS px (re-measured on resize). */
function useWidth<T extends HTMLElement>(): [React.RefObject<T>, number] {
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

function Panel({ title, children, wide, actions, className }: { title: string; children: React.ReactNode; wide?: boolean; actions?: React.ReactNode; className?: string }) {
  return (
    <section className={`panel ${wide ? 'wide' : ''} ${className ?? ''}`}>
      <div className="panel-head">
        <h3>{title}</h3>
        {actions}
      </div>
      {children}
    </section>
  );
}

function RankList({ items, name, pct, detailLabel, onClick }: { items: Ranked[]; name: (id: string) => string; pct?: boolean; detailLabel?: string; onClick?: (id: string) => void }) {
  const t = useT();
  if (!items.length) return <p className="muted small">{t('none')}</p>;
  const max = Math.max(...items.map((i) => i.score), 0.0001);
  return (
    <ol className="rank">
      {items.map((it) => (
        <li key={it.id} onClick={onClick ? () => onClick(it.id) : undefined} className={onClick ? 'click' : ''}>
          <span className="rank-name">{name(it.id)}</span>
          <span className="rank-bar"><span style={{ width: `${(it.score / max) * 100}%` }} /></span>
          <span className="rank-val" title={detailLabel}>{pct ? `${Math.round(it.score * 100)}%` : it.detail ?? it.score}</span>
        </li>
      ))}
    </ol>
  );
}

/** Answers per day (last 30 days) or per month. Single series → no legend; hover tooltip per bar. */
function ActivityChart({ data, daily }: { data: ActivityBucket[]; daily: boolean }) {
  const { settings } = useApp();
  const t = useT();
  const [hov, setHov] = useState<number | null>(null);
  const [wrap, width] = useWidth<HTMLDivElement>();
  // drawn at the panel's real width (1 unit = 1 px), so text stays its normal size on any screen
  const W = Math.max(320, width || 840), H = Math.round(Math.min(220, Math.max(130, W * 0.16))), pad = 26;
  const max = Math.max(5, ...data.map((d) => d.reviews));
  const bw = (W - pad) / data.length;
  const ja = settings.lang === 'ja';
  const label = (k: string) => (daily ? k.slice(5).replace('-', '/') : ja ? `${k.slice(0, 4)}年${Number(k.slice(5))}月` : new Date(Number(k.slice(0, 4)), Number(k.slice(5)) - 1, 1).toLocaleDateString('en', { month: 'short', year: 'numeric' }));
  const tickEvery = daily ? 7 : Math.ceil(data.length / 8);
  const d = hov != null ? data[hov] : null;
  return (
    <div className="chart" ref={wrap}>
      <svg viewBox={`0 0 ${W} ${H + 18}`} width={W} height={H + 18} onMouseLeave={() => setHov(null)}>
        <line x1={pad} x2={W} y1={H} y2={H} className="axis" />
        <text x={0} y={10} className="tick">{max}</text>
        {data.map((b, i) => {
          const h = (b.reviews / max) * (H - 14);
          return (
            <g key={b.key} onMouseEnter={() => setHov(i)}>
              <rect x={pad + i * bw} y={0} width={bw} height={H} fill="transparent" />
              {b.reviews > 0 && <rect x={pad + i * bw + 1} y={H - h} width={Math.max(1, bw - 2)} height={h} rx={1.5} className={`bar ${hov === i ? 'hov' : ''}`} />}
              {(data.length - 1 - i) % tickEvery === 0 && (
                <text x={pad + i * bw + bw / 2} y={H + 14} className="tick" textAnchor="middle">
                  {daily ? b.key.slice(5).replace('-', '/') : b.key.slice(2).replace('-', '/')}
                </text>
              )}
            </g>
          );
        })}
      </svg>
      {d && (
        <div className="chart-tip">
          {label(d.key)} · {d.reviews} {ja ? '問' : 'answers'}
          {d.reviews > 0 && ` · ${t('accuracy')} ${Math.round((d.correct / d.reviews) * 100)}%`}
          {d.ms > 0 && ` · ${formatDuration(d.ms, settings.lang)}`}
        </div>
      )}
    </div>
  );
}

/**
 * Anki-style study calendar: the last 53 weeks, one cell per day (columns = weeks, Sunday on top),
 * coloured by the number of answers that day.
 */
function Heatmap({ counts }: { counts: Map<string, number> }) {
  const { settings } = useApp();
  const t = useT();
  const [hov, setHov] = useState<{ d: string; n: number; x: number; y: number } | null>(null);
  const ja = settings.lang === 'ja';
  const today = new Date();
  today.setHours(12, 0, 0, 0);
  const start = new Date(today);
  start.setDate(start.getDate() - 7 * 52 - today.getDay()); // Sunday, 52 full weeks back
  const days: { d: string; n: number; col: number; row: number; month: number; date: number }[] = [];
  for (let i = 0, cur = new Date(start); cur <= today; i++, cur.setDate(cur.getDate() + 1)) {
    const d = localDate(cur.getTime());
    days.push({ d, n: counts.get(d) ?? 0, col: Math.floor(i / 7), row: cur.getDay(), month: cur.getMonth(), date: cur.getDate() });
  }
  const studied = days.filter((x) => x.n > 0);
  const max = Math.max(1, ...days.map((x) => x.n));
  // 4 intensity steps scaled to this learner's busiest day
  const shade = (n: number) => (n === 0 ? 0 : n <= max * 0.25 ? 1 : n <= max * 0.5 ? 2 : n <= max * 0.75 ? 3 : 4);
  const fills = ['var(--heat-0)', 'var(--heat-1)', 'var(--heat-2)', 'var(--heat-3)', 'var(--heat-4)'];
  // streaks (a day with no answers yet today doesn't break the current streak)
  let best = 0, run = 0;
  for (const x of days) {
    run = x.n > 0 ? run + 1 : 0;
    best = Math.max(best, run);
  }
  let now = 0;
  for (let i = days.length - 1; i >= 0; i--) {
    if (days[i].n > 0) now++;
    else if (i === days.length - 1) continue;
    else break;
  }
  // compact: cells sized so the year fits the (narrow) panel width, between 6 and 13 px per day
  const [wrap, width] = useWidth<HTMLDivElement>();
  const L = 24, T = 16;
  const cols = days[days.length - 1].col + 1;
  const C = Math.max(6, Math.min(13, Math.floor(((width || 400) - L) / cols)));
  const G = Math.max(2, Math.round(C * 0.18));
  const W = L + cols * C, H = T + 7 * C;
  const monthNames = ja ? ['1月', '2月', '3月', '4月', '5月', '6月', '7月', '8月', '9月', '10月', '11月', '12月'] : ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const dayNames = ja ? ['', '月', '', '水', '', '金', ''] : ['', 'Mon', '', 'Wed', '', 'Fri', ''];
  return (
    <div className="heatmap" ref={wrap}>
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
              fill={fills[shade(x.n)]}
              className={x.d === localDate(Date.now()) ? 'today' : ''}
              onMouseEnter={(e) => {
                const r = (e.currentTarget.ownerSVGElement as SVGSVGElement).getBoundingClientRect();
                const b = e.currentTarget.getBoundingClientRect();
                setHov({ d: x.d, n: x.n, x: b.left - r.left + b.width / 2, y: b.top - r.top });
              }}
            />
          ))}
        </svg>
        {hov && (
          <div className="heatmap-tip" style={{ left: hov.x, top: hov.y }}>
            {t('hmTip', { d: hov.d.replace(/-/g, '/'), n: hov.n })}
          </div>
        )}
      </div>
      <div className="heatmap-foot small">
        <span>{t('daysStudied', { n: studied.length, of: days.length, pct: `${Math.round((studied.length / days.length) * 100)}%` })}</span>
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

/** Introduced / familiar / mastered counts over time (from daily snapshots). Three ordered series, legend + direct labels. */
function HistoryChart({ snaps }: { snaps: Snapshot[] }) {
  const t = useT();
  const s = [...snaps].sort((a, b) => a.date.localeCompare(b.date)).slice(-90);
  if (s.length < 2) return <p className="muted small">{t('none')} — {s.length ? s[0].date : ''}</p>;
  const W = 420, H = 120, pad = 30;
  const max = Math.max(5, ...s.map((x) => x.introduced));
  const x = (i: number) => pad + (i / (s.length - 1)) * (W - pad - 50);
  const y = (v: number) => H - (v / max) * (H - 10);
  const series: [keyof Snapshot, string, string][] = [
    ['introduced', LEVEL_COLORS[2], t('introduced')],
    ['familiar', LEVEL_COLORS[4], t('familiar')],
    ['mastered', '#6f9a63', t('mastered')],
  ];
  return (
    <div className="chart">
      <svg viewBox={`0 0 ${W} ${H + 18}`}>
        <line x1={pad} x2={W - 50} y1={H} y2={H} className="axis" />
        <text x={0} y={12} className="tick">{max}</text>
        {series.map(([k, c, label]) => {
          const d = s.map((p, i) => `${i ? 'L' : 'M'}${x(i)},${y(p[k] as number)}`).join('');
          const last = s[s.length - 1][k] as number;
          return (
            <g key={k}>
              <path d={d} fill="none" stroke={c === LEVEL_COLORS[2] ? '#c9cf8a' : c} strokeWidth={2} strokeLinejoin="round" />
              <text x={W - 46} y={y(last) + 4} className="tick">{label} {last}</text>
            </g>
          );
        })}
        <text x={pad} y={H + 14} className="tick">{s[0].date.slice(5)}</text>
        <text x={W - 50} y={H + 14} className="tick" textAnchor="end">{s[s.length - 1].date.slice(5)}</text>
      </svg>
    </div>
  );
}
