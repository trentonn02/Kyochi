import { useCallback, useEffect, useMemo, useState } from 'react';
import { navigate, useApp, useT, useProgressVersion } from '../app/context';
import { loadPrefGeometry, type UnitGeometry } from '../data/geometry';
import { AtlasMap, type Highlight } from '../components/AtlasMap';
import { PlaceName, PrefName, EnName } from '../components/PlaceName';
import { UnitInfo } from '../components/UnitInfo';
import { kindLabel } from '../components/labels';
import type { Unit } from '../data/types';
import { play } from '../sound/sound';
import { islandCodes } from '../geo/islands';
import { subprefOf } from '../geo/subprefs';

export function PrefectureView({ code, unit }: { code: string; unit?: string }) {
  const { db, settings } = useApp();
  const t = useT();
  useProgressVersion();
  const pref = db.pref(code)!;
  const region = db.regionOfPref(code);
  const [geo, setGeo] = useState<UnitGeometry | null>(null);
  const [hover, setHover] = useState<{ code: string; x: number; y: number } | null>(null);
  const [selected, setSelected] = useState<string | null>(unit ?? null);

  useEffect(() => {
    let alive = true;
    loadPrefGeometry(db, code).then((g) => alive && setGeo(g));
    return () => {
      alive = false;
    };
  }, [db, code]);
  useEffect(() => setSelected(unit ?? null), [unit]);

  const resolve = useCallback((c: string) => c, []);
  const highlights = useMemo<Highlight[]>(() => (selected ? [{ code: selected, kind: 'selected' }] : []), [selected]);
  const labelFor = useCallback(
    (c: string) => {
      const u = db.unit(c);
      if (!u || u.kind === 'unassigned') return null;
      const text = settings.lang === 'en' ? u.en ?? u.name : u.name;
      return { text, lon: u.label[0], lat: u.label[1] };
    },
    [db, settings.lang]
  );
  const islands = settings.includeTokyoIslands ? null : islandCodes(['13']);
  const units = db.units.filter((u) => u.pref === code && u.kind !== 'unassigned' && !islands?.has(u.code));
  const counts = countByKind(units);
  const hu = hover ? db.unit(hover.code) : null;
  const su = selected ? db.unit(selected) : null;
  const select = (c: string | null) => {
    setSelected(c);
    history.replaceState(null, '', `#/pref/${code}${c ? '/' + c : ''}`);
  };

  return (
    <div className="pref-view enter">
      <div className="pref-map">
        {geo ? (
          <AtlasMap
            geometry={geo}
            prefCodes={[code]}
            resolve={resolve}
            highlights={highlights}
            onHover={(c, p) => setHover(c && p ? { code: c, x: p.x, y: p.y } : null)}
            onSelect={(c) => {
              const u = c ? db.unit(c) : null;
              if (u && u.kind !== 'unassigned') {
                play('select');
                select(c);
              }
              else if (!c) select(null);
            }}
            labels={settings.mapLabels}
            labelFor={labelFor}
            focus={su ? { codes: [su.code], key: 'sel' + su.code, mode: 'pan' } : undefined}
          />
        ) : (
          <div className="map-loading">{t('loading')}</div>
        )}
        {hu && hover && <UnitTooltip unit={hu} x={hover.x} y={hover.y} />}
      </div>
      <aside className="pref-side">
        <button className="back-link" onClick={() => navigate({ name: 'home' })}>
          ← {t('backToJapan')}
        </button>
        <div className="pref-head">
          <div className="label-small">{settings.lang === 'ja' ? `${region.name}地方` : `${region.en} region`}</div>
          <h1 className="pref-title">
            <PrefName pref={pref} />
          </h1>
          <div className="pref-en">{pref.en} Prefecture</div>
          <div className="pref-counts">
            {counts.map(([k, n]) => (
              <span key={k}>
                {t(k as any)} <b>{n}</b>
              </span>
            ))}
          </div>
        </div>
        <hr className="rule" />
        {su ? (
          <UnitInfo unit={su} onClose={() => select(null)} onSelect={(c) => select(c)} />
        ) : (
          <div className="side-hint">{t('selectHint')}</div>
        )}
        <div className="side-foot">
          <button className="btn primary" onClick={() => navigate({ name: 'study', scope: `pref:${code}` })}>
            {t('studyThis')}
          </button>
        </div>
      </aside>
    </div>
  );
}

function countByKind(units: Unit[]): [string, number][] {
  const order: [string, (u: Unit) => boolean][] = [
    ['kind_designated', (u) => u.kind === 'designated-city'],
    ['kind_city', (u) => u.kind === 'city'],
    ['kind_specialWard', (u) => u.kind === 'special-ward'],
    ['kind_cityWard', (u) => u.kind === 'city-ward'],
    ['kind_town', (u) => u.kind === 'town'],
    ['kind_village', (u) => u.kind === 'village' && !u.northern],
    ['northern', (u) => !!u.northern],
  ];
  return order.map(([k, f]) => [k, units.filter(f).length] as [string, number]).filter(([, n]) => n > 0);
}

export function UnitTooltip({ unit, x, y, children }: { unit: Unit; x: number; y: number; children?: React.ReactNode }) {
  const { db, settings } = useApp();
  const t = useT();
  const parent = unit.parent ? db.unit(unit.parent) : null;
  return (
    <div className="tooltip" style={{ left: Math.min(x + 16, window.innerWidth - 300), top: y + 14 }}>
      <div className="tt-name">
        <PlaceName unit={unit} />
      </div>
      {unit.kind !== 'unassigned' && (settings.showEnglish || settings.lang === 'en') && (
        <div className="tt-en">
          <EnName unit={unit} />
        </div>
      )}
      <div className="tt-meta">
        {kindLabel(unit, t)}
        {parent && <> · {t('parentCity', { city: parent.name })}</>}
        {unit.gun && <> · {unit.gun}</>}
        {unit.northern && <> · {t('northern')}</>}
      </div>
      {subprefOf(unit) && <div className="tt-meta">{subprefOf(unit)}</div>}
      {children && <div className="tt-extra">{children}</div>}
    </div>
  );
}
