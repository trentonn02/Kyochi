// World mode's study screen: choose a continent, see what's left today, start. Same layout as the main study screen.
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { Ctx, useApp, useT } from '../app/context';
import { Heatmap } from '../components/Heatmap';
import { ReviewLimits } from '../components/ReviewLimits';
import { Course } from '../quiz/course';
import { Planner } from '../quiz/planner';
import type { Settings } from '../settings/settings';
import { play } from '../sound/sound';
import { nextDayStart } from '../srs/day';
import { metalTier } from '../srs/tiers';
import type { ReviewLog } from '../srs/types';
import { dueByDay, reviewsByDay } from '../stats/stats';
import { CONTINENTS, continentName, studiedContinents, type ContinentId, type World } from './data';
import { GlobeIcon, WorldSwitch } from './entry';
import { useW } from './strings';
import { WorldSession, type SessionMode } from './WorldSession';

/** The main mode's question picker on world mode's places and progress: one continent, or every country (null). Continents
 *  stand in for prefectures, with their own daily allowance and review settings. */
export function worldPlanner(world: World, continent: string | null, settings: Settings, seed = Date.now()): Planner {
  return new Planner(world.db, continent ? { type: 'pref', code: continent } : { type: 'japan' }, { ...settings, categories: { ...settings.categories, city: true, town: settings.worldTiny } }, world.progress, seed, world.order);
}
/** What a session asks: the chosen continent, or all studied continents one after another (most reviews due first). */
export const worldSource = (world: World, continent: string | null, settings: Settings) =>
  continent ? worldPlanner(world, continent, settings) : new Course(studiedContinents(settings.worldOff).map((c) => worldPlanner(world, c, settings)));
export const useWorldVersion = (world: World) => useSyncExternalStore(world.progress.subscribe, () => world.progress.version);
export const worldMastery = (world: World, continent: string | null, tiny: boolean) => {
  const cs = world.countries(continent ?? undefined, tiny);
  return cs.length ? cs.reduce((a, c) => a + world.progress.level(c.code), 0) / (cs.length * 5) : 0;
};

export function WorldStudy({ world, active }: { world: World; active: boolean }) {
  // null: the whole world, like every active prefecture in the main mode
  const [continent, setContinent] = useState<ContinentId | null>(null);
  const [running, setRunning] = useState<null | SessionMode>(null);
  if (running) return <WorldSession world={world} continent={continent} mode={running} active={active} onMode={setRunning} onExit={() => setRunning(null)} />;
  return <Lobby world={world} continent={continent} onContinent={setContinent} onStart={setRunning} />;
}

function Lobby({ world, continent, onContinent, onStart }: { world: World; continent: ContinentId | null; onContinent: (c: ContinentId | null) => void; onStart: (m: SessionMode) => void }) {
  const app = useApp();
  const { settings } = app;
  const t = useT();
  const w = useW();
  const ja = settings.lang === 'ja';
  const areaName = continent ? continentName(continent, ja) : w('allContinents');
  const version = useWorldVersion(world);
  const planner = useMemo(() => worldSource(world, continent, settings), [world, continent, settings]);
  const s = planner.summary();
  // random study, on each continent's map or on the whole world's: any studied country, whatever is chosen here (as in the main mode)
  // (without the continents switched off in its settings, unless that leaves none)
  const places = worldPlanner(world, null, settings, 1).studied();
  const studied = places.filter((u) => !settings.worldRandomOff.includes(u.pref)).length || places.length;
  const mastery = worldMastery(world, continent, settings.worldTiny);
  const [logs, setLogs] = useState<ReviewLog[]>([]);
  useEffect(() => {
    let alive = true;
    void world.progress.logs().then((l) => alive && setLogs(l));
    return () => {
      alive = false;
    };
  }, [world, version]);
  const heat = useMemo(() => reviewsByDay(logs, new Set(planner.units.map((u) => u.code))), [logs, planner]);
  const due = useMemo(() => dueByDay(planner.units, world.progress), [planner, world, version]); // eslint-disable-line react-hooks/exhaustive-deps
  const min = Math.max(1, Math.round((nextDayStart() - Date.now()) / 60_000));
  const resetIn = t('resetIn', { when: min < 60 ? t('inMinutes', { n: min }) : t('inHours', { n: Math.floor(min / 60) }) });
  return (
    <div className="study-lobby world enter">
      <div className="lobby-inner">
        <h1 className="lobby-title">{w('mode')}</h1>
        <div className="scope-picker">
          <span className="world-area">{areaName}</span>
          <WorldSwitch on />
        </div>
        <section className="active-prefs world-continents">
          <div className="label-small">{w('continents')}</div>
          <ul>
            {CONTINENTS.map((c) => {
              const pl = worldPlanner(world, c.id, settings, 1);
              const x = pl.summary();
              const off = settings.worldOff.includes(c.id);
              const m = worldMastery(world, c.id, settings.worldTiny);
              const tier = metalTier(m);
              return (
                <li key={c.id}>
                  <button className={`active-pref ${tier ? 'metal ' + tier : ''} ${continent === c.id ? 'on' : ''} ${off ? 'aside' : ''}`} aria-pressed={continent === c.id} title={`${w('countries', { n: x.total })} · ${Math.round(m * 100)}%${off ? ` · ${w('aside')}` : ''}`} onClick={() => (play('tap'), onContinent(continent === c.id ? null : c.id))}>
                    <span className="ap-name">{ja ? c.ja : c.en}</span>
                    <span className={`ap-due ${x.due ? 'has' : ''}`}>{t('activeDue', { n: x.due })}</span>
                    {x.fresh > 0 && <span className="ap-new">{t('activeNew', { n: x.fresh })}</span>}
                    {pl.dailyLimitReached() && (
                      <span className="ap-maxed" title={t('dailyLimit')} aria-label={t('dailyLimit')}>
                        ★
                      </span>
                    )}
                    <span className="ap-meter" aria-hidden>
                      <span style={{ width: `${m * 100}%` }} />
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
        <div className="lobby-stats">
          <Stat n={s.newLeft} label={t('newToday')} />
          <Stat n={s.learning} label={t('learning')} />
          <Stat n={s.due} label={t('dueNow')} accent sub={resetIn} />
        </div>
        <div className="lobby-bar" title={`${Math.round(mastery * 100)}%`}>
          <span style={{ width: `${mastery * 100}%` }} />
        </div>
        {continent && (
          <div className="lobby-limits">
            <Ctx.Provider value={{ ...app, db: world.db }}>
              <ReviewLimits pref={continent} />
            </Ctx.Provider>
          </div>
        )}
        <div className="lobby-actions">
          <button className="btn primary big" onClick={() => onStart('study')}>
            {t('start')}
          </button>
          <button className="btn big random-btn" onClick={() => onStart('random')} disabled={!studied} title={studied ? w('randomNote', { n: studied }) : w('randomEmpty')}>
            <span aria-hidden>⤨</span> {t('randomStudy')}
          </button>
          <button className="btn big random-btn whole-btn" onClick={() => onStart('whole')} disabled={!studied} title={studied ? w('wholeNote', { n: studied }) : w('randomEmpty')}>
            <span>
              <GlobeIcon size={17} />
            </span>{' '}
            {w('wholeWorld')}
          </button>
        </div>
        <section className="lobby-heatmap">
          <div className="label-small">
            {t('heatmap')} · {areaName}
          </div>
          <Heatmap counts={heat} due={due} center />
        </section>
      </div>
    </div>
  );
}

export function Stat({ n, label, accent, sub }: { n: number; label: string; accent?: boolean; sub?: string }) {
  return (
    <div className={`stat ${accent ? 'accent' : ''}`}>
      <div className="stat-n">{n.toLocaleString()}</div>
      <div className="stat-l">
        {label}
        {sub && <span className="stat-sub">{sub}</span>}
      </div>
    </div>
  );
}
