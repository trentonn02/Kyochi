import { useApp, useT } from '../app/context';
import type { Scope } from '../data/types';

/** Choose a study/statistics scope: all of Japan, one of the 8 regions, or one prefecture. */
export function ScopePicker({ scope, onChange, allowJapan = true, all }: { scope: Scope; onChange: (s: Scope) => void; allowJapan?: boolean; all?: { on: boolean; label: string; onPick: () => void } }) {
  const { db, settings } = useApp();
  const t = useT();
  const ja = settings.lang === 'ja';
  const regionId = scope.type === 'region' ? scope.id : scope.type === 'pref' ? db.regionOfPref(scope.code).id : db.regions[0].id;
  // `all`: an extra first choice (Study: every actively studied prefecture); while it is on, nothing else is
  const off = !!all?.on;
  const is = (k: Scope['type']) => (!off && scope.type === k ? 'on' : '');
  return (
    <div className="scope-picker">
      <div className="seg">
        {all && (
          <button className={all.on ? 'on' : ''} onClick={all.onPick}>
            {all.label}
          </button>
        )}
        {allowJapan && (
          <button className={is('japan')} onClick={() => onChange({ type: 'japan' })}>
            {t('scopeJapan')}
          </button>
        )}
        <button className={is('region')} onClick={() => onChange({ type: 'region', id: regionId })}>
          {t('scopeRegion')}
        </button>
        <button className={is('pref')} onClick={() => onChange({ type: 'pref', code: scope.type === 'pref' ? scope.code : db.region(regionId)!.prefs[0] })}>
          {t('scopePref')}
        </button>
      </div>
      {!off && scope.type === 'region' && (
        <select className="select" value={scope.id} onChange={(e) => onChange({ type: 'region', id: e.target.value })}>
          {db.regions.map((r) => (
            <option key={r.id} value={r.id}>
              {ja ? r.name : r.en}
            </option>
          ))}
        </select>
      )}
      {!off && scope.type === 'pref' && (
        <select className="select" value={scope.code} onChange={(e) => onChange({ type: 'pref', code: e.target.value })}>
          {db.regions.map((r) => (
            <optgroup key={r.id} label={ja ? r.name : r.en}>
              {r.prefs.map((c) => (
                <option key={c} value={c}>
                  {ja ? db.pref(c)!.name : db.pref(c)!.en}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      )}
    </div>
  );
}
