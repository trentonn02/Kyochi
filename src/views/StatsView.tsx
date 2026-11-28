import { useCallback, useEffect, useMemo, useState } from 'react';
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
import { dailyActivity, difficultyRanking, filteredUnits, mostReviewed, prefRanking, regionRanking, summarize, type CatFilter, type Ranked } from '../stats/stats';
import type { ReviewLog } from '../srs/types';
import type { Snapshot } from '../storage/store';

const ALL_CATS: CatFilter = { city: true, town: true, village: true, specialWard: true, cityWard: true };
const EXCLUDED_FILL = '#ece8df';

export function StatsView() {
  const { db, progress, settings } = useApp();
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

  const prefRank = useMemo(() => prefRanking(db, cats, progress).filter((r) => prefCodes.includes(r.id)), [db, cats, progress, prefCodes, version]); // eslint-disable-line react-hooks/exhaustive-deps
  const best = [...prefRank].filter((r) => r.score > 0).sort((a, b) => b.score - a.score).slice(0, 5);
  const worst = [...prefRank].sort((a, b) => a.score - b.score).slice(0, 5);
  const regions = useMemo(() => regionRanking(db, cats, progress), [db, cats, progress, version]); // eslint-disable-line react-hooks/exhaustive-deps
  const difficult = useMemo(() => difficultyRanking(db, cats, progress).filter((r) => prefCodes.includes(r.id)).slice(0, 5), [db, cats, progress, prefCodes, version]); // eslint-disable-line react-hooks/exhaustive-deps
  const reviewed = useMemo(() => mostReviewed(units, progress, 8), [units, progress, version]); // eslint-disable-line react-hooks/exhaustive-deps
  const activity = useMemo(() => dailyActivity(logs, 42, unitSet), [logs, unitSet]);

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

  return (
    <div className="stats-view enter">
      <div className="stats-filters">
        <ScopePicker scope={scope} onChange={(s) => { setScope(s); setSelected(null); }} />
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

      <div className="stats-grid">
        <section className="stats-map-wrap">
          <div className="stats-map">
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
                <Kpi n={summary.reviews} label={t('totalReviews')} />
                <Kpi n={summary.correct} label={t('totalCorrect')} />
                <Kpi n={summary.incorrect} label={t('totalIncorrect')} />
                <Kpi n={summary.due} label={t('workload')} />
              </div>
              <LevelBar levels={summary.levels} total={summary.total} />
              <p className="muted small">{ja ? '「長期記憶」は、二つの方向の両方で記憶の安定度が30日以上かつ現在の想起確率が85%以上の区域です。一度の正解では到達しません。' : '“Mastered” requires memory stability ≥ 30 days in BOTH directions and current recall ≥ 85% — never a single correct answer.'}</p>
            </>
          )}
        </aside>
      </div>

      <div className="stats-panels">
        <Panel title={t('dailyActivity')}>
          <ActivityChart data={activity} />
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
          <RankList items={reviewed} name={unitName} detailLabel={ja ? '正解/回答' : 'correct/total'} onClick={setSelected} />
        </Panel>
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

function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="panel">
      <h3>{title}</h3>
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

/** Reviews per day, last 6 weeks. Single series → no legend; hover tooltip per bar. */
function ActivityChart({ data }: { data: { date: string; reviews: number; correct: number }[] }) {
  const [hov, setHov] = useState<number | null>(null);
  const W = 420, H = 120, pad = 18;
  const max = Math.max(5, ...data.map((d) => d.reviews));
  const bw = (W - pad) / data.length;
  return (
    <div className="chart">
      <svg viewBox={`0 0 ${W} ${H + 18}`} onMouseLeave={() => setHov(null)}>
        <line x1={pad} x2={W} y1={H} y2={H} className="axis" />
        <text x={0} y={10} className="tick">{max}</text>
        {data.map((d, i) => {
          const h = (d.reviews / max) * (H - 14);
          return (
            <g key={d.date} onMouseEnter={() => setHov(i)}>
              <rect x={pad + i * bw} y={0} width={bw} height={H} fill="transparent" />
              {d.reviews > 0 && <rect x={pad + i * bw + 1} y={H - h} width={Math.max(1, bw - 2)} height={h} rx={1.5} className={`bar ${hov === i ? 'hov' : ''}`} />}
            </g>
          );
        })}
        <text x={pad} y={H + 14} className="tick">{data[0].date.slice(5)}</text>
        <text x={W} y={H + 14} className="tick" textAnchor="end">{data[data.length - 1].date.slice(5)}</text>
      </svg>
      {hov != null && (
        <div className="chart-tip">
          {data[hov].date} · {data[hov].reviews} ({data[hov].correct} ○)
        </div>
      )}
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
