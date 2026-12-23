// World mode's study screen: choose a continent, see what's left today, start. Same layout as the main study screen.
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { useApp, useT } from '../app/context';
import { Heatmap } from '../components/Heatmap';
import { Planner } from '../quiz/planner';
import type { Settings } from '../settings/settings';
import { play } from '../sound/sound';
import { nextDayStart } from '../srs/day';
import { metalTier } from '../srs/tiers';
import type { ReviewLog } from '../srs/types';
import { dueByDay, reviewsByDay } from '../stats/stats';
import { CONTINENTS, continentName, type ContinentId, type World } from './data';
import { WorldSwitch } from './entry';
import { useW } from './strings';
import { WorldSession } from './WorldSession';

/** The main mode's question picker on world mode's places and progress (default daily limit, per continent). */
export function worldPlanner(world: World, continent: string, settings: Settings, seed = Date.now()): Planner {
  return new Planner(world.db, { type: 'pref', code: continent }, { ...settings, categories: { ...settings.categories, city: true }, prefReview: {} }, world.progress, seed, world.order);
}
export const useWorldVersion = (world: World) => useSyncExternalStore(world.progress.subscribe, () => world.progress.version);
export const worldMastery = (world: World, continent: string) => {
  const cs = world.countries(continent);
  return cs.length ? cs.reduce((a, c) => a + world.progress.level(c.code), 0) / (cs.length * 5) : 0;
};

export function WorldStudy({ world, continent, onContinent }: { world: World; continent: ContinentId; onContinent: (c: ContinentId) => void }) {
  const [running, setRunning] = useState<null | 'study' | 'random'>(null);
  if (running) return <WorldSession world={world} continent={continent} random={running === 'random'} onExit={() => setRunning(null)} />;
  return <Lobby world={world} continent={continent} onContinent={onContinent} onStart={setRunning} />;
}

function Lobby({ world, continent, onContinent, onStart }: { world: World; continent: ContinentId; onContinent: (c: ContinentId) => void; onStart: (m: 'study' | 'random') => void }) {
  const { settings } = useApp();
  const t = useT();
  const w = useW();
  const ja = settings.lang === 'ja';
  const version = useWorldVersion(world);
  const planner = useMemo(() => worldPlanner(world, continent, settings), [world, continent, settings]);
  const s = planner.summary();
  const studied = planner.studied().length;
  const mastery = worldMastery(world, continent);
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
          <span className="world-area">{continentName(continent, ja)}</span>
          <WorldSwitch on />
        </div>
        <section className="active-prefs world-continents">
          <div className="label-small">{w('continents')}</div>
          <ul>
            {CONTINENTS.map((c) => {
              if (!c.ready)
                return (
                  <li key={c.id}>
                    <button className="active-pref" disabled>
                      <span className="ap-name">{ja ? c.ja : c.en}</span>
                      <span className="ap-due">{w('soon')}</span>
                    </button>
                  </li>
                );
              const x = worldPlanner(world, c.id, settings, 1).summary();
              const m = worldMastery(world, c.id);
              const tier = metalTier(m);
              return (
                <li key={c.id}>
                  <button className={`active-pref ${tier ? 'metal ' + tier : ''} ${continent === c.id ? 'on' : ''}`} aria-pressed={continent === c.id} title={`${w('countries', { n: x.total })} · ${Math.round(m * 100)}%`} onClick={() => (play('tap'), onContinent(c.id))}>
                    <span className="ap-name">{ja ? c.ja : c.en}</span>
                    <span className={`ap-due ${x.due ? 'has' : ''}`}>{t('activeDue', { n: x.due })}</span>
                    {x.fresh > 0 && <span className="ap-new">{t('activeNew', { n: x.fresh })}</span>}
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
        <div className="lobby-actions">
          <button className="btn primary big" onClick={() => onStart('study')}>
            {t('start')}
          </button>
          <button className="btn big random-btn" onClick={() => onStart('random')} disabled={!studied} title={studied ? w('randomNote', { n: studied }) : w('randomEmpty')}>
            <span aria-hidden>⤨</span> {t('randomStudy')}
          </button>
        </div>
        <section className="lobby-heatmap">
          <div className="label-small">
            {t('heatmap')} · {continentName(continent, ja)}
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
