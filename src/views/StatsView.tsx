import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { navigate, useApp, useT, useProgressVersion } from '../app/context';
import type { Category, Scope } from '../data/types';
import { loadNational, loadPrefsGeometry, type UnitGeometry } from '../data/geometry';
import { CanvasMap } from '../components/CanvasMap';
import { AtlasMap } from '../components/AtlasMap';
import { ScopePicker } from '../components/ScopePicker';
import { UnitInfo } from '../components/UnitInfo';
import { UnitTooltip } from './PrefectureView';
import { LEVEL_COLORS } from '../srs/mastery';
import { play } from '../sound/sound';
import { Heatmap, HeatPalettePicker, useWidth } from '../components/Heatmap';
import {
  activityFromDays,
  activitySeries,
  difficultyFromLogs,
  difficultyRanking,
  mostReviewed,
  filteredUnits,
  logsInPeriod,
  mostReviewedFromLogs,
  periodStart,
  periodSummary,
  prefRanking,
  regionRanking,
  firstReviewDay,
  reviewsByDay,
  dueByDay,
  nextDue,
  summarize,
  type ActivityBucket,
  type CatFilter,
  type Period,
  type Ranked,
} from '../stats/stats';
import { flushStudyTime, formatDuration, loadStudyTime, studyTimeByDay, subscribeStudyTime, totalStudyTime, type StudyTime } from '../stats/studyTime';
import type { ReviewLog } from '../srs/types';
import { usePhone } from '../app/install';
import type { ProgressStore } from '../srs/progress';
import { WorldStatsButton } from '../world/entry';
import type { SharedProgress } from '../social/profile';
import { ProfileBadge, SocialIcon, TravelIcon } from '../social/ProfileBadge';
import { TierMedal } from '../components/TierMedal';
import { prefTiers, TIERS, TIER_MIN } from '../srs/tiers';

/** phones: the Progress page shows one section at a time, picked from a tab bar */
type PhoneTab = 'map' | 'summary' | 'activity' | 'ranks';
const PHONE_TABS: PhoneTab[] = ['map', 'summary', 'activity', 'ranks'];

const ALL_CATS: CatFilter = { city: true, town: true, village: true, specialWard: true, cityWard: true };
const EXCLUDED_FILL = '#ece8df';

/** someone else's shared progress, shown read-only on this screen (Social) */
export interface SharedStats {
  progress: SharedProgress;
  /** replaces the top line (their name, the way back, their travel log) */
  header: ReactNode;
}

export function StatsView({ shared }: { shared?: SharedStats } = {}) {
  const app = useApp();
  const { db, settings, setSettings } = app;
  // a shared profile answers the same questions as the own progress store (get / level / score)
  const progress = useMemo(() => (shared ? (shared.progress as unknown as ProgressStore) : app.progress), [shared?.progress, app.progress]); // eslint-disable-line react-hooks/exhaustive-deps
  const t = useT();
  const ownVersion = useProgressVersion();
  const version = shared ? 0 : ownVersion;
  const sp = shared?.progress; // stable while the same profile is shown (the header is rebuilt every render)
  const [scope, setScope] = useState<Scope>({ type: 'japan' });
  const [cats, setCats] = useState<CatFilter>(ALL_CATS);
  const [national, setNational] = useState<UnitGeometry | null>(null);
  const [detail, setDetail] = useState<UnitGeometry | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [hover, setHover] = useState<{ code: string; x: number; y: number } | null>(null);
  const [logs, setLogs] = useState<ReviewLog[]>([]);
  const [period, setPeriod] = useState<Period>('all');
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
  const phone = usePhone();
  const [tab, setTabState] = useState<PhoneTab>(() => {
    try {
      const v = localStorage.getItem('kyouchi.statsTab') as PhoneTab | null;
      return v && PHONE_TABS.includes(v) ? v : 'map';
    } catch {
      return 'map';
    }
  });
  const viewRef = useRef<HTMLDivElement>(null);
  const setTab = (k: PhoneTab) => {
    setTabState(k);
    viewRef.current?.scrollTo({ top: 0 });
    try {
      localStorage.setItem('kyouchi.statsTab', k);
    } catch {
      /* ignore */
    }
  };
  // which sections are on screen: all of them on larger screens, the chosen tab on phones
  const show = (k: PhoneTab) => !phone || tab === k;
  const [time, setTime] = useState<StudyTime>({});
  const [timeVer, setTimeVer] = useState(0);
  useEffect(() => {
    if (sp) return setTime(sp.share.time ?? {});
    void flushStudyTime().then(loadStudyTime).then((d) => setTime({ ...d }));
    return subscribeStudyTime(() => {
      setTimeVer((v) => v + 1);
      void loadStudyTime().then((d) => setTime({ ...d }));
    });
  }, [sp]);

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
    if (sp) {
      setLogs([]);
      return;
    }
    progress.logs().then(setLogs);
  }, [progress, version, sp]);

  const units = useMemo(() => filteredUnits(db, prefCodes, cats), [db, prefCodes, cats]);
  const unitSet = useMemo(() => new Set(units.map((u) => u.code)), [units]);
  const summary = useMemo(() => summarize(units, progress), [units, progress, version]); // eslint-disable-line react-hooks/exhaustive-deps
  // prefectures in each tier, across all of Japan (the same mastery and tiers as the study screen and the main menu)
  const tierCounts = useMemo(() => {
    const n = { bronze: 0, silver: 0, gold: 0, diamond: 0 };
    for (const tier of Object.values(prefTiers(db, settings, progress))) if (tier) n[tier]++;
    return n;
  }, [db, settings, progress, version]); // eslint-disable-line react-hooks/exhaustive-deps

  /** color of a drawn map code: its own level, or its designated city's level when only 市 are shown */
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
  // "actively studying" prefectures (shown on the study screen); a shared profile shows its owner's, read-only
  const activePrefs = shared ? shared.progress.share.activePrefs ?? [] : settings.activePrefs;
  const isActive = (c: string) => activePrefs.includes(c);
  // each active prefecture's mastery, the same figure as its own 習熟度 (mean learning stage of its places)
  const activeMastery = useMemo(
    () => new Map(activePrefs.filter((c) => db.pref(c)).map((c) => [c, summarize(filteredUnits(db, [c], cats), progress).masteryPct])),
    [db, activePrefs, cats, progress, version] // eslint-disable-line react-hooks/exhaustive-deps
  );
  // prefecture waiting for "reset?" to be confirmed
  const [resetting, setResetting] = useState<string | null>(null);
  const toggleActive = (c: string) => {
    if (shared) return;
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
  // a shared profile has no review log, only answers counted per day and prefecture (and its cards' totals)
  const sharedDays = useMemo(() => (sp ? sp.dayCounts(prefSet) : null), [sp, prefSet]);
  const ps = useMemo(() => {
    if (!sharedDays) return periodSummary(plogs);
    let reviews = 0, correct = 0;
    for (const [d, e] of sharedDays) if (!from || d >= from) (reviews += e.n), (correct += e.ok);
    return { reviews, correct, accuracy: reviews ? correct / reviews : null };
  }, [plogs, sharedDays, from]);
  const timeByDay = useMemo(() => studyTimeByDay(time, prefSet), [time, prefSet, timeVer]); // eslint-disable-line react-hooks/exhaustive-deps
  const timeTotal = useMemo(() => totalStudyTime(time, prefSet, from), [time, prefSet, from, timeVer]); // eslint-disable-line react-hooks/exhaustive-deps
  const difficult = useMemo(
    () => (sp ? difficultyRanking(db, cats, progress) : difficultyFromLogs(db, plogs)).filter((r) => prefCodes.includes(r.id)).slice(0, 5),
    [db, plogs, prefCodes, sp, cats, progress]
  );
  const reviewed = useMemo(() => (sp ? mostReviewed(units, progress, 8) : mostReviewedFromLogs(plogs, 8)), [plogs, sp, units, progress]);
  const activity = useMemo(
    () => (sharedDays ? activityFromDays(sharedDays, period, timeByDay) : activitySeries(plogs, period, timeByDay)),
    [plogs, sharedDays, period, timeByDay]
  );
  const firstDay = useMemo(() => firstReviewDay(logs), [logs]);
  const heat = useMemo(
    () => (sharedDays ? new Map([...sharedDays].map(([d, e]) => [d, e.n] as [string, number])) : reviewsByDay(logs, unitSet)),
    [logs, unitSet, sharedDays]
  );
  const dueDays = useMemo(() => dueByDay(units, progress), [units, progress, version]); // eslint-disable-line react-hooks/exhaustive-deps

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
                onHover={(c, p) => setHover(c && p ? { code: c, x: p.x, y: p.y } : null)} onSelect={setSelected} labels="none" showWardBoundaries className="theme-borders" noSatellite />
            ) : <div className="map-loading">{t('loading')}</div>}
            <Legend />
          </div>
          {hu && hover && (
            <div className="tooltip-wrap">
              <UnitTooltip unit={hu} x={hover.x} y={hover.y}>
                <span className="swatch" style={{ background: LEVEL_COLORS[progress.level(hu.code)] }} /> {t(`level${progress.level(hu.code)}` as any)}
                <NextDue code={hu.code} progress={progress} />
              </UnitTooltip>
            </div>
          )}
        </section>
  );

  const kpiSummary = (
    <>
      <div className="kpis">
        <Kpi n={`${Math.round(summary.masteryPct * 100)}%`} label={t('masteryPct')} big />
        <Kpi n={summary.introduced} of={summary.total} label={t('introduced')} />
        <Kpi n={summary.familiar} of={summary.total} label={t('familiar')} />
        <Kpi n={summary.mastered} of={summary.total} label={t('mastered')} />
        <Kpi n={summary.due} label={t('workload')} />
      </div>
      <div className="kpi-period-head label-small">
        {t(`p${period}` as any)}
        {scope.type === 'pref' ? ` · ${prefName(scope.code)}` : scope.type === 'region' ? ` · ${ja ? db.region(scope.id)!.name : db.region(scope.id)!.en}` : ja ? ' · 全国' : ' · All of Japan'}
      </div>
      <div className="kpis">
        <Kpi n={formatDuration(timeTotal, settings.lang)} label={t('timeSpent')} big />
        <Kpi n={ps.accuracy == null ? '—' : `${Math.round(ps.accuracy * 100)}%`} label={t('accuracy')} />
        <Kpi n={ps.reviews} label={t('reviewsCount')} />
      </div>
      <LevelBar levels={summary.levels} total={summary.total} />
      <div className="kpi-period-head label-small tier-head">
        {t('tierCountsHead')}
        <TierInfo />
      </div>
      <div className="tier-counts">
        {TIERS.map((tier) => (
          <span key={tier} className={`tier-count ${tierCounts[tier] ? '' : 'none'}`} title={t(`tier_${tier}` as any)}>
            <TierMedal tier={tier} size={13} />
            <span className="tc-l">{t(`tier_${tier}` as any)}</span>
            <span className="tc-n">{tierCounts[tier]}</span>
          </span>
        ))}
      </div>
    </>
  );
  // the side column: a picked place's details, else the numbers. Phones: details under the map, numbers in their own tab
  const unitInfo = su ? <UnitInfo unit={su} onClose={() => setSelected(null)} onSelect={setSelected} compact source={shared ? progress : undefined} /> : null;
  const sideContent = !phone ? unitInfo ?? kpiSummary : tab === 'map' ? unitInfo : tab === 'summary' ? kpiSummary : null;
  // a place picked from a ranking list is shown on the map (phones switch to the map tab)
  const pickUnit = (c: string) => {
    setSelected(c);
    if (phone) setTab('map');
  };

  return (
    <div ref={viewRef} className={`stats-view enter${phone ? ` phone tab-${tab}` : ''}${shared ? ' shared' : ''}`}>
      {/* the top line: whose progress this is, then Social and the travel log */}
      <div className="stats-top">
        {shared ? (
          shared.header
        ) : (
          <>
            <ProfileBadge name={settings.profileName} code={settings.profileCode} own />
            <button className="travel-open" onClick={() => (play('tap'), navigate({ name: 'social' }))} title={t('socialTitle')}>
              <SocialIcon />
              <span>{t('socialTitle')}</span>
            </button>
            {/* the personal travel log: a small side feature, opened from here */}
            <button className="travel-open" onClick={() => (play('tap'), navigate({ name: 'travel' }))} title={t('progressTravel')}>
              <TravelIcon />
              <span>{t('progressTravel')}</span>
            </button>
            <WorldStatsButton />
          </>
        )}
      </div>
      <div className="stats-filters">
        <ScopePicker scope={scope} onChange={(s) => { setScope(s); setSelected(null); }} />
        {scope.type === 'pref' && !shared && (
          <button className={`active-toggle ${isActive(scope.code) ? 'on' : ''}`} onClick={() => toggleActive(scope.code)} aria-pressed={isActive(scope.code)}>
            <span aria-hidden>{isActive(scope.code) ? '★' : '☆'}</span> {isActive(scope.code) ? t('activeMarked') : t('activeMark')}
          </button>
        )}
        {scope.type === 'pref' && !shared && (
          <button className="pref-reset-btn" title={t('prefReset')} aria-label={t('prefReset')} onClick={() => (play('tap'), setResetting(scope.code))}>
            <TrashIcon />
          </button>
        )}
        {resetting && (
          <ResetPrefDialog
            name={prefName(resetting)}
            en={db.pref(resetting)?.en ?? resetting}
            onCancel={() => setResetting(null)}
            onConfirm={() => {
              const code = resetting;
              setResetting(null);
              play('select');
              void progress.resetPref(code);
            }}
          />
        )}
        <div className="period-filter">
          <span className="label-small">{t('period')}</span>
          <div className="seg">
            {(['all', '12m', '30d'] as Period[]).map((p) => (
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

      {phone && (
        <div className="stats-tabs" role="tablist">
          {PHONE_TABS.map((k) => (
            <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => tab !== k && (play('tap'), setTab(k))}>
              {t(`statsTab_${k}` as any)}
            </button>
          ))}
        </div>
      )}

      <div className="stats-dash">
        {show('map') && (mapFull ? <section className="stats-map-wrap" /> : mapSection)}
        {show('map') && mapFull && createPortal(<div className="stats-map-overlay">{mapSection}</div>, document.body)}

        {sideContent && <aside className="stats-side">{sideContent}</aside>}

        {show('activity') && (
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
          {actView === 'heatmap' ? (
            <>
              <Heatmap counts={heat} due={dueDays} since={sharedDays ? undefined : firstDay} />
              <HeatPalettePicker />
            </>
          ) : (
            <ActivityChart data={activity} daily={period === '30d'} />
          )}
        </Panel>
        )}

        {show('ranks') && (
        <div className="stats-panels">
        <Panel title={t('activePrefs')} className="active-panel">
          {activePrefs.length === 0 ? (
            <p className="muted small">{shared ? t('none') : t('activeNoneStats')}</p>
          ) : (
            <ol className="rank">
              {activePrefs
                .filter((c) => db.pref(c))
                .map((c) => ({ c, m: activeMastery.get(c) ?? 0 }))
                // furthest along first
                .sort((a, b) => b.m - a.m)
                .map(({ c, m }) => {
                return (
                  <li key={c} className="click" onClick={() => setScope({ type: 'pref', code: c })}>
                    <span className="rank-name">★ {prefName(c)}</span>
                    <span className="rank-bar"><span style={{ width: `${m * 100}%` }} /></span>
                    <span className="rank-val">
                      {Math.round(m * 100)}%
                      {!shared && (
                        <button className="mini" title={t('presetDelete')} aria-label={t('presetDelete')} onClick={(e) => (e.stopPropagation(), toggleActive(c))}>
                          ×
                        </button>
                      )}
                    </span>
                  </li>
                );
              })}
            </ol>
          )}
          {!shared && (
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
          )}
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
          <RankList items={reviewed} name={unitName} detailLabel={ja ? '正答率' : 'accuracy'} onClick={pickUnit} />
        </Panel>
        </div>
        )}
      </div>
    </div>
  );
}

/** "Next review: Dec 3" for a hovered place (nothing for places not studied yet). */
function NextDue({ code, progress }: { code: string; progress: Pick<ProgressStore, 'get'> }) {
  const { settings } = useApp();
  const t = useT();
  const due = nextDue(code, progress);
  if (due == null) return null;
  const now = Date.now();
  const ja = settings.lang === 'ja';
  const d = new Date(due);
  const sameYear = d.getFullYear() === new Date(now).getFullYear();
  const date =
    due <= now
      ? t('nextDueNow')
      : d.toDateString() === new Date(now).toDateString()
        ? t('nextDueToday')
        : ja
        ? `${sameYear ? '' : d.getFullYear() + '年'}${d.getMonth() + 1}月${d.getDate()}日`
        : d.toLocaleDateString('en', { month: 'short', day: 'numeric', ...(sameYear ? {} : { year: 'numeric' }) });
  return <div className="tip-next">{t('nextDue', { d: date })}</div>;
}

export function Kpi({ n, of, label, big }: { n: number | string; of?: number; label: string; big?: boolean }) {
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

export function LevelBar({ levels, total }: { levels: number[]; total: number }) {
  const t = useT();
  return (
    <div className="level-bar" role="img" aria-label="distribution">
      {levels.map((n, i) =>
        n ? <span key={i} style={{ flex: n, background: LEVEL_COLORS[i] }} title={`${t(`level${i}` as any)}: ${n} / ${total}`} /> : null
      )}
    </div>
  );
}

export function Legend() {
  const t = useT();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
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
    <div className="map-legend" ref={ref}>
      <button className="legend-info-btn" aria-expanded={open} title={t('levelInfo')} aria-label={t('levelInfo')} onClick={() => setOpen((o) => !o)}>
        i
      </button>
      {LEVEL_COLORS.map((c, i) => (
        <span key={i}>
          <i style={{ background: c }} />
          {t(`level${i}` as any)}
        </span>
      ))}
      {open && (
        <div className="legend-info" role="dialog" aria-label={t('levelInfo')}>
          <div className="label-small">{t('levelInfo')}</div>
          <dl>
            {LEVEL_COLORS.map((c, i) => (
              <div key={i}>
                <dt>
                  <i style={{ background: c }} />
                  {t(`level${i}` as any)}
                </dt>
                <dd>{t(`levelInfo${i}` as any)}</dd>
              </div>
            ))}
          </dl>
          <p className="muted small">{t('levelInfoNote')}</p>
        </div>
      )}
    </div>
  );
}

/** "i" after 都道府県のランク: a small popout with what each tier needs. */
function TierInfo() {
  const t = useT();
  // where the popout sits (fixed to the window, so the scrolling side column doesn't clip it); null = closed
  const [at, setAt] = useState<{ top?: number; bottom?: number; left: number; width: number } | null>(null);
  const ref = useRef<HTMLSpanElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!at) return;
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : e.type !== 'pointerdown' || !(ref.current?.contains(e.target as Node) || pop.current?.contains(e.target as Node))) setAt(null);
    };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', close);
    window.addEventListener('resize', close);
    document.addEventListener('scroll', close, true);
    return () => {
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('keydown', close);
      window.removeEventListener('resize', close);
      document.removeEventListener('scroll', close, true);
    };
  }, [at]);
  const toggle = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (at) return setAt(null);
    const r = e.currentTarget.getBoundingClientRect();
    // as wide as the side column it belongs to (within the window), under the button — or above it near the bottom
    const col = e.currentTarget.closest('.stats-side, .stats-summary, section')?.getBoundingClientRect();
    const width = Math.min(300, window.innerWidth - 24, col ? Math.max(240, col.width - 16) : 300);
    const left = Math.max(12, Math.min(r.left - 12, (col ? col.right : window.innerWidth - 12) - width, window.innerWidth - width - 12));
    const below = window.innerHeight - r.bottom > 300;
    setAt(below ? { top: r.bottom + 8, left, width } : { bottom: window.innerHeight - r.top + 8, left, width });
  };
  return (
    <span className="tier-info-wrap" ref={ref}>
      <button className="tier-info-btn" aria-expanded={!!at} title={t('tierInfo')} aria-label={t('tierInfo')} onClick={toggle}>
        i
      </button>
      {at &&
        createPortal(
        <div className="tier-info" role="dialog" aria-label={t('tierInfo')} style={at} ref={pop}>
          <div className="label-small">{t('tierInfo')}</div>
          <dl>
            {TIERS.map((tier) => (
              <div key={tier}>
                <dt>
                  <TierMedal tier={tier} size={13} />
                  {t(`tier_${tier}` as any)}
                </dt>
                <dd>{TIER_MIN[tier] >= 1 ? t('tierFull') : t('tierAbove', { pct: Math.round(TIER_MIN[tier] * 100) })}</dd>
              </div>
            ))}
          </dl>
          <p className="muted small">{t('tierInfoNote')}</p>
        </div>,
        document.body
      )}
    </span>
  );
}

export function TrashIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M2.5 4h11M6.5 4V2.5h3V4M4 4l.7 9.2a1 1 0 0 0 1 .8h4.6a1 1 0 0 0 1-.8L12 4M6.8 6.8v4.4M9.2 6.8v4.4" />
    </svg>
  );
}

/** "Are you sure you want to reset CHIBA?" — resetting a prefecture's progress (the review log is kept). */
export function ResetPrefDialog({ name, en, note, onCancel, onConfirm }: { name: string; en: string; note?: string; onCancel: () => void; onConfirm: () => void }) {
  const { settings } = useApp();
  const t = useT();
  const ja = settings.lang === 'ja';
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onCancel();
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [onCancel]);
  return createPortal(
    <div className="upd-overlay" onPointerDown={(e) => e.target === e.currentTarget && onCancel()}>
      <div className="upd-dialog reset-dialog" role="alertdialog" aria-modal="true" aria-labelledby="reset-title">
        <h2 id="reset-title">
          {ja ? (
            <>
              <b>{name}</b>をリセットしてもよろしいですか？
            </>
          ) : (
            <>
              Are you sure you want to reset <b>{en.toUpperCase()}</b>?
            </>
          )}
        </h2>
        <p className="muted small">{note ?? t('prefResetNote')}</p>
        <div className="upd-actions">
          <button className="btn ghost" autoFocus onClick={onCancel}>
            {t('prefResetCancel')}
          </button>
          <button className="btn primary reset-go" onClick={onConfirm}>
            {t('prefResetGo')}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}

export function HeatIcon() {
  return (
    <svg width="16" height="12" viewBox="0 0 16 12" aria-hidden>
      {[0, 1, 2, 3].map((c) => [0, 1, 2].map((r) => <rect key={`${c}${r}`} x={c * 4} y={r * 4} width="3" height="3" rx="0.6" fill="currentColor" opacity={[0.35, 0.7, 1, 0.5][(c + r) % 4]} />))}
    </svg>
  );
}
export function BarsIcon() {
  return (
    <svg width="16" height="12" viewBox="0 0 16 12" aria-hidden>
      {[5, 9, 3, 11, 7].map((h, i) => <rect key={i} x={i * 3.2} y={12 - h} width="2.4" height={h} rx="0.5" fill="currentColor" />)}
    </svg>
  );
}

export function Panel({ title, children, wide, actions, className }: { title: string; children: React.ReactNode; wide?: boolean; actions?: React.ReactNode; className?: string }) {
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

export function RankList({ items, name, pct, detailLabel, onClick }: { items: Ranked[]; name: (id: string) => string; pct?: boolean; detailLabel?: string; onClick?: (id: string) => void }) {
  const t = useT();
  if (!items.length) return <p className="muted small">{t('none')}</p>;
  const max = Math.max(...items.map((i) => i.score), 0.0001);
  return (
    <ol className="rank">
      {items.map((it) => (
        <li key={it.id} onClick={onClick ? () => onClick(it.id) : undefined} className={onClick ? 'click' : ''}>
          <span className="rank-name">{name(it.id)}</span>
          <span className="rank-bar"><span style={{ width: `${(it.score / max) * 100}%` }} /></span>
          <span className="rank-val" title={[detailLabel, it.answers != null ? t('answersN', { n: it.answers }) : null].filter(Boolean).join(' · ') || undefined}>
            {pct ? `${Math.round(it.score * 100)}%` : it.detail ?? Math.round(it.score)}
          </span>
        </li>
      ))}
    </ol>
  );
}

/** Answers per day (last 30 days) or per month. Single series → no legend; hover tooltip per bar. */
export function ActivityChart({ data, daily }: { data: ActivityBucket[]; daily: boolean }) {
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

