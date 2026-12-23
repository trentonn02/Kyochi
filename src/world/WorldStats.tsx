// World mode's progress screen: the whole world's figures or one continent's, with the main progress screen's parts. The
// map always shows a single continent.
import { useEffect, useMemo, useState } from 'react';
import { navigate, useApp, useT } from '../app/context';
import { usePhone } from '../app/install';
import { CardStats } from '../components/CardStats';
import { Heatmap, HeatPalettePicker } from '../components/Heatmap';
import { TierMedal } from '../components/TierMedal';
import { play } from '../sound/sound';
import { LEVEL_COLORS } from '../srs/mastery';
import type { ProgressStore } from '../srs/progress';
import { metalTier, TIERS } from '../srs/tiers';
import type { ReviewLog } from '../srs/types';
import { formatDuration } from '../stats/studyTime';
import { activitySeries, dueByDay, logsInPeriod, mostReviewedFromLogs, periodStart, periodSummary, reviewsByDay, summarize, type Period, type Ranked } from '../stats/stats';
import { ActivityChart, BarsIcon, HeatIcon, Kpi, Legend, LevelBar, Panel, RankList, ResetPrefDialog, TrashIcon } from '../views/StatsView';
import { CONTINENTS, continentName, type ContinentId, type World } from './data';
import { GlobeIcon } from './entry';
import { subregionName, useW } from './strings';
import { WorldMap } from './WorldMap';
import { useWorldVersion, worldMastery } from './WorldStudy';

type Tab = 'map' | 'summary' | 'activity' | 'ranks';
const TABS: Tab[] = ['map', 'summary', 'activity', 'ranks'];

export function WorldStats({ world, continent, onContinent }: { world: World; continent: ContinentId; onContinent: (c: ContinentId) => void }) {
  const { settings, setSettings } = useApp();
  const t = useT();
  const w = useW();
  /** null: the whole world */
  const [scope, setScope] = useState<ContinentId | null>(null);
  const choose = (c: ContinentId | null) => {
    setScope(c);
    setSelected(null);
    if (c) onContinent(c);
  };
  const ja = settings.lang === 'ja';
  const phone = usePhone();
  const version = useWorldVersion(world);
  // the statistics functions only read cards and levels
  const progress = world.progress as unknown as ProgressStore;
  const [tab, setTab] = useState<Tab>('map');
  const show = (k: Tab) => !phone || tab === k;
  const [period, setPeriod] = useState<Period>('all');
  const [selected, setSelected] = useState<string | null>(null);
  const [hover, setHover] = useState<{ code: string; x: number; y: number } | null>(null);
  const [bars, setBars] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [logs, setLogs] = useState<ReviewLog[]>([]);
  useEffect(() => {
    let alive = true;
    void world.progress.logs().then((l) => alive && setLogs(l));
    return () => {
      alive = false;
    };
  }, [world, version]);

  const countries = useMemo(() => world.countries(scope ?? undefined, settings.worldTiny), [world, scope, settings.worldTiny]);
  const codes = useMemo(() => new Set(countries.map((c) => c.code)), [countries]);
  const summary = useMemo(() => summarize(countries, progress), [countries, progress, version]); // eslint-disable-line react-hooks/exhaustive-deps
  const from = periodStart(period);
  const plogs = useMemo(() => logsInPeriod(logs, codes, from), [logs, codes, from]);
  const ps = periodSummary(plogs);
  const timeByDay = world.progress.timeByDay(scope ?? undefined);
  const timeTotal = [...timeByDay].reduce((a, [d, ms]) => a + (!from || d >= from ? ms : 0), 0);
  const heat = useMemo(() => reviewsByDay(logs, codes), [logs, codes]);
  const due = useMemo(() => dueByDay(countries, progress), [countries, progress, version]); // eslint-disable-line react-hooks/exhaustive-deps
  const name = (c: string) => {
    const x = world.country(c);
    return x ? (ja ? x.name : x.en) : c;
  };
  const subregions = useMemo<Ranked[]>(() => {
    const m = new Map<string, number[]>();
    for (const c of countries) m.set(c.sub, [...(m.get(c.sub) ?? []), progress.level(c.code) / 5]);
    return [...m].map(([id, l]) => ({ id, score: l.reduce((a, b) => a + b, 0) / l.length })).sort((a, b) => b.score - a.score);
  }, [countries, progress, version]); // eslint-disable-line react-hooks/exhaustive-deps
  const continents = CONTINENTS.map((c) => ({ id: c.id as string, score: worldMastery(world, c.id, settings.worldTiny) })).sort((a, b) => b.score - a.score);
  const tierCount = (k: string) => continents.filter((c) => metalTier(c.score) === k).length;
  const isActive = (c: string) => !settings.worldOff.includes(c);
  const toggleActive = (c: string) => (play('tap'), setSettings({ ...settings, worldOff: isActive(c) ? [...settings.worldOff, c] : settings.worldOff.filter((x) => x !== c) }));
  const difficult = useMemo<Ranked[]>(() => {
    const m = new Map<string, { n: number; bad: number }>();
    for (const l of plogs) {
      const e = m.get(l.unit) ?? { n: 0, bad: 0 };
      e.n++;
      if (!l.correct) e.bad++;
      m.set(l.unit, e);
    }
    return [...m]
      .filter(([, e]) => e.n >= 3 && e.bad > 0)
      .map(([id, e]) => ({ id, score: e.bad / e.n, detail: `${Math.round((e.bad / e.n) * 100)}%`, answers: e.n }))
      .sort((a, b) => b.score - a.score)
      .slice(0, 8);
  }, [plogs]);
  const tier = scope ? metalTier(summary.masteryPct) : '';
  const areaName = scope ? continentName(scope, ja) : w('wholeWorld');

  const pick = (c: string | null) => {
    if (c) play('select');
    setSelected(c);
    if (c) onContinent(world.country(c)!.pref as ContinentId);
    if (c && phone) setTab('map');
  };
  const sel = selected ? world.country(selected) : null;
  const level = (c: string) => (
    <>
      <span className="swatch" style={{ background: LEVEL_COLORS[progress.level(c)] }} /> {t(`level${progress.level(c)}` as 'level0')}
    </>
  );
  const info = sel && (
    <div className="world-info">
      <div className="world-info-head">
        <h2>{ja ? sel.name : sel.en}</h2>
        <button className="mini" onClick={() => setSelected(null)} aria-label="×">
          ×
        </button>
      </div>
      <div className="muted">
        {settings.showEnglish && <>{ja ? sel.en : sel.name} · </>}
        {subregionName(sel.sub, ja)}
      </div>
      <p>{level(sel.code)}</p>
      <CardStats unit={sel.code} source={progress} />
    </div>
  );
  const kpis = (
    <>
      <div className="kpis">
        <Kpi n={`${Math.round(summary.masteryPct * 100)}%`} label={t('masteryPct')} big />
        <Kpi n={summary.introduced} of={summary.total} label={t('introduced')} />
        <Kpi n={summary.familiar} of={summary.total} label={t('familiar')} />
        <Kpi n={summary.mastered} of={summary.total} label={t('mastered')} />
        <Kpi n={summary.due} label={t('workload')} />
      </div>
      <div className="kpi-period-head label-small">
        {t(`p${period}` as 'pall')} · {areaName}
        {tier && (
          <>
            {' '}
            · <TierMedal tier={tier} size={13} /> {t(`tier_${tier}` as 'tier_gold')}
          </>
        )}
      </div>
      <div className="kpis">
        <Kpi n={formatDuration(timeTotal, settings.lang)} label={t('timeSpent')} big />
        <Kpi n={ps.accuracy == null ? '—' : `${Math.round(ps.accuracy * 100)}%`} label={t('accuracy')} />
        <Kpi n={ps.reviews} label={t('reviewsCount')} />
      </div>
      <LevelBar levels={summary.levels} total={summary.total} />
      {!scope && (
        <>
          <div className="kpi-period-head label-small tier-head">{w('tiers')}</div>
          <div className="tier-counts">
            {TIERS.map((k) => (
              <span key={k} className={`tier-count ${tierCount(k) ? '' : 'none'}`} title={t(`tier_${k}`)}>
                <TierMedal tier={k} size={13} />
                <span className="tc-l">{t(`tier_${k}`)}</span>
                <span className="tc-n">{tierCount(k)}</span>
              </span>
            ))}
          </div>
        </>
      )}
    </>
  );
  const side = !phone ? info || kpis : tab === 'map' ? info : tab === 'summary' ? kpis : null;
  const hovered = hover ? world.country(hover.code) : null;

  return (
    <div className={`stats-view world enter${phone ? ` phone tab-${tab}` : ''}`}>
      <div className="stats-top">
        <button className="travel-open world-back" onClick={() => (play('tap'), navigate({ name: 'stats' }))}>
          ← {w('toJapanStats')}
        </button>
        <button className="travel-open" onClick={() => (play('tap'), navigate({ name: 'world', part: 'study' }))}>
          <GlobeIcon size={15} />
          <span>{w('toStudy')}</span>
        </button>
      </div>
      <div className="stats-filters">
        <select className="select" value={scope ?? ''} aria-label={w('continents')} onChange={(e) => choose((e.target.value || null) as ContinentId | null)}>
          <option value="">{w('wholeWorld')}</option>
          {CONTINENTS.map((c) => (
            <option key={c.id} value={c.id}>
              {ja ? c.ja : c.en}
            </option>
          ))}
        </select>
        {scope && (
          <>
            <button className={`active-toggle ${isActive(scope) ? 'on' : ''}`} onClick={() => toggleActive(scope)} aria-pressed={isActive(scope)}>
              <span aria-hidden>{isActive(scope) ? '★' : '☆'}</span> {isActive(scope) ? t('activeMarked') : t('activeMark')}
            </button>
            <button className="pref-reset-btn" title={w('reset')} aria-label={w('reset')} onClick={() => (play('tap'), setResetting(true))}>
              <TrashIcon />
            </button>
          </>
        )}
        {resetting && scope && (
          <ResetPrefDialog
            name={continentName(scope, true)}
            en={continentName(scope, false)}
            note={w('resetNote')}
            onCancel={() => setResetting(false)}
            onConfirm={() => {
              setResetting(false);
              play('select');
              void world.progress.reset(scope);
            }}
          />
        )}
        <div className="period-filter">
          <span className="label-small">{t('period')}</span>
          <div className="seg">
            {(['all', '12m', '30d'] as Period[]).map((p) => (
              <button key={p} className={period === p ? 'on' : ''} onClick={() => setPeriod(p)}>
                {t(`p${p}` as 'pall')}
              </button>
            ))}
          </div>
        </div>
      </div>
      {phone && (
        <div className="stats-tabs" role="tablist">
          {TABS.map((k) => (
            <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => tab !== k && (play('tap'), setTab(k))}>
              {t(`statsTab_${k}`)}
            </button>
          ))}
        </div>
      )}
      <div className="stats-dash">
        {show('map') && (
          <section className="stats-map-wrap">
            <div className="stats-map">
              <WorldMap
                world={world}
                continent={continent}
                fill={(c) => LEVEL_COLORS[progress.level(c)]}
                resolve={(c) => (codes.has(c) ? c : null)}
                highlights={selected ? [{ code: selected, kind: 'selected' }] : []}
                onHover={(c, p) => setHover(c && p ? { code: c, x: p.x, y: p.y } : null)}
                onSelect={pick}
                labels="none"
                className="theme-borders"
              />
              {!scope && (
                <div className="seg small world-map-tabs">
                  {CONTINENTS.map((c) => (
                    <button key={c.id} className={continent === c.id ? 'on' : ''} aria-pressed={continent === c.id} onClick={() => (play('tap'), setSelected(null), onContinent(c.id))}>
                      {ja ? c.ja : c.en}
                    </button>
                  ))}
                </div>
              )}
              <Legend />
            </div>
            {hovered && hover && (
              <div className="tooltip" style={{ left: hover.x + 14, top: hover.y + 12 }}>
                <div className="tt-name">{ja ? hovered.name : hovered.en}</div>
                <div className="tt-meta">{level(hovered.code)}</div>
              </div>
            )}
          </section>
        )}
        {side && <aside className="stats-side">{side}</aside>}
        {show('activity') && (
          <Panel
            className="dash-activity"
            title={bars ? `${t(period === '30d' ? 'dailyActivity' : 'monthlyActivity')} · ${t(`p${period}` as 'pall')}` : t('heatmap')}
            actions={
              <div className="seg small act-switch">
                <button className={bars ? '' : 'on'} onClick={() => setBars(false)} title={t('heatmap')} aria-label={t('heatmap')}>
                  <HeatIcon />
                </button>
                <button className={bars ? 'on' : ''} onClick={() => setBars(true)} title={t('dailyActivity')} aria-label={t('dailyActivity')}>
                  <BarsIcon />
                </button>
              </div>
            }
          >
            {bars ? (
              <ActivityChart data={activitySeries(plogs, period, timeByDay)} daily={period === '30d'} />
            ) : (
              <>
                <Heatmap counts={heat} due={due} />
                <HeatPalettePicker />
              </>
            )}
          </Panel>
        )}
        {show('ranks') && (
          <div className="stats-panels">
            {scope ? (
              <Panel title={w('subregions')}>
                <RankList items={subregions} name={(s) => subregionName(s, ja)} pct />
              </Panel>
            ) : (
              <Panel title={w('continentRank')}>
                <RankList items={continents} name={(c) => `${isActive(c) ? '★' : '☆'} ${continentName(c, ja)}`} pct onClick={(c) => (play('tap'), choose(c as ContinentId))} />
              </Panel>
            )}
            <Panel title={w('difficult')}>
              <RankList items={difficult} name={name} onClick={pick} />
            </Panel>
            <Panel title={w('reviewed')}>
              <RankList items={mostReviewedFromLogs(plogs, 8)} name={name} detailLabel={t('accuracy')} onClick={pick} />
            </Panel>
          </div>
        )}
      </div>
    </div>
  );
}
