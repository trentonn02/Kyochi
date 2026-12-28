// The settings behind the cog at the top during random study and "Whole world": the main mode's menu, for continents.
// (The top bar draws the cog; the session hands it this menu, see app/studyIndicator.ts.)
import { useMemo } from 'react';
import { useApp, useT } from '../app/context';
import { RANDOM_FORMATS } from '../quiz/planner';
import { clampPerPref, RANDOM_PER_PREF_RANGE, type Settings } from '../settings/settings';
import { play } from '../sound/sound';
import { CONTINENTS, type World } from './data';
import { useW } from './strings';
import type { SessionMode } from './WorldSession';
import { useWorldVersion, worldPlanner } from './WorldStudy';

export function WorldRandomMenu({ world, mode, onMode }: { world: World; mode: SessionMode; onMode: (m: SessionMode) => void }) {
  const t = useT();
  const w = useW();
  const { settings, setSettings } = useApp();
  const version = useWorldVersion(world);
  const ja = settings.lang === 'ja';
  const n = settings.worldPerContinent;
  const [lo, hi] = RANDOM_PER_PREF_RANGE;
  const set = (patch: Partial<Settings>) => (play('tap'), setSettings({ ...settings, ...patch }));
  // continents with at least one studied country
  const studied = useMemo(() => {
    const has = new Set(worldPlanner(world, null, settings, 1).studied().map((u) => u.pref));
    return CONTINENTS.filter((c) => has.has(c.id));
  }, [world, version, settings.worldTiny]); // eslint-disable-line react-hooks/exhaustive-deps
  const off = new Set(settings.worldRandomOff);
  const fOff = new Set(settings.worldFormatsOff);
  const onCount = studied.filter((c) => !off.has(c.id)).length;
  const maps: [SessionMode, string, string][] = [
    ['whole', w('wholeWorld'), w('mapWholeNote')],
    ['random', w('mapContinent'), w('mapContinentNote')],
  ];
  return (
    <div className="nr-menu" role="dialog" aria-label={t('randomSettings')}>
      <div className="nr-row">
        <span className="nr-label">{t('randomLayout')}</span>
        <span className="nr-seg" role="group" aria-label={t('randomLayout')}>
          {maps.map(([m, label, note]) => (
            <button key={m} className={mode === m ? 'on' : ''} aria-pressed={mode === m} title={note} onClick={() => (play('tap'), onMode(m))}>
              {label}
            </button>
          ))}
        </span>
      </div>
      <div className="nr-row">
        <span className="nr-label" title={w('perContinentNote')}>
          {w('perContinent')}
        </span>
        <span className="nr-step" role="group" aria-label={w('perContinentNote')}>
          <button onClick={() => set({ worldPerContinent: clampPerPref(n - 1) })} disabled={n <= lo} aria-label={t('randomPerPrefLess')}>
            −
          </button>
          <span className="nr-n">{t('randomPerPref', { n })}</span>
          <button onClick={() => set({ worldPerContinent: clampPerPref(n + 1) })} disabled={n >= hi} aria-label={t('randomPerPrefMore')}>
            +
          </button>
        </span>
      </div>
      <div className="nr-pool">
        <div className="nr-pool-head">
          <span className="nr-label">{t('randomFormats')}</span>
        </div>
        <div className="nr-prefs">
          {RANDOM_FORMATS.map((f) => {
            const on = !fOff.has(f);
            const last = on && fOff.size >= RANDOM_FORMATS.length - 1;
            return (
              <button key={f} className={on ? 'on' : ''} aria-pressed={on} disabled={last} title={last ? t('randomLastOn') : t(`randomFormatHint_${f}`)} onClick={() => set({ worldFormatsOff: on ? [...settings.worldFormatsOff, f] : settings.worldFormatsOff.filter((x) => x !== f) })}>
                {t(`randomFormat_${f}`)}
              </button>
            );
          })}
        </div>
      </div>
      <div className="nr-pool">
        <div className="nr-pool-head">
          <span className="nr-label">{w('randomContinents')}</span>
          {studied.some((c) => off.has(c.id)) && (
            <button className="nr-all" onClick={() => set({ worldRandomOff: [] })}>
              {t('randomAllOn')}
            </button>
          )}
        </div>
        <p className="nr-note">{w('randomContinentsNote')}</p>
        <div className="nr-prefs">
          {studied.map((c) => {
            const on = !off.has(c.id);
            const last = on && onCount <= 1;
            return (
              <button key={c.id} className={on ? 'on' : ''} aria-pressed={on} disabled={last} title={last ? t('randomLastOn') : undefined} onClick={() => set({ worldRandomOff: on ? [...settings.worldRandomOff, c.id] : settings.worldRandomOff.filter((x) => x !== c.id) })}>
                {ja ? c.ja : c.en}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
