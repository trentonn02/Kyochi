// The main mode's map, given countries instead of municipalities: AtlasMap looks places up in the app context, so it
// runs inside a context holding world mode's database (and none of the Japan-only layers).
import { useEffect, useMemo, useState, type ComponentProps } from 'react';
import type { GeoProjection } from 'd3-geo';
import { Ctx, useApp, useT } from '../app/context';
import { usePhone } from '../app/install';
import { AtlasMap } from '../components/AtlasMap';
import { play } from '../sound/sound';
import { KM_PER_DEG, loadContinentMap, type ContinentMap, type World } from './data';
import { useW } from './strings';

type Props = Omit<ComponentProps<typeof AtlasMap>, 'geometry' | 'prefCodes' | 'overlay' | 'noSatellite' | 'context'> & { world: World; continent: string };
const HOME = { codes: [] as string[], key: 'home', maxZoom: 1 };

export function WorldMap({ world, continent, ...map }: Props) {
  const app = useApp();
  const t = useT();
  const w = useW();
  const phone = usePhone();
  const [geo, setGeo] = useState<(ContinentMap & { id: string }) | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true;
    setFailed(false);
    loadContinentMap(continent).then((g) => alive && setGeo({ ...g, id: continent }), () => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, [continent]);
  const ctx = useMemo(
    () => ({ ...app, db: world.db, settings: { ...app.settings, showRivers: false, satellite: false, subprefBorders: false, includeTokyoIslands: true }, setSettings: () => {} }),
    [app, world]
  );
  const tiny = useMemo(() => (app.settings.worldTiny ? world.countries(continent).filter((c) => c.tiny) : []), [world, continent, app.settings.worldTiny]);

  // the button for a crowded group of tiny countries; a new question (its own focus) takes over again
  const group = tiny.length ? world.groups(continent)[0] : undefined;
  const focus = map.focus ?? HOME;
  const [zoomed, setZoomed] = useState<string | null>(null);
  const inGroup = !!group && zoomed === continent + focus.key;

  if (geo?.id !== continent) return <div className="map-loading">{failed ? t('loadFailed') : t('loading')}</div>;
  const kindOf = (code: string) => map.highlights?.filter((h) => h.code === code).pop()?.kind;
  /** a circle to see and tap, never so big that it covers the next one; gone once the country itself is big enough */
  const circles = (proj: GeoProjection, k: number) => {
    const at = tiny.map((c) => ({ c, p: proj(c.label)! }));
    const pxPerKm = (Math.abs(proj([1, 0])![0] - proj([0, 0])![0]) / KM_PER_DEG) * k;
    return at.map(({ c, p }) => {
      if (Math.sqrt(c.areaKm2) * pxPerKm > 30) return null;
      const near = Math.min(...at.filter((o) => o.c !== c).map((o) => Math.hypot(o.p[0] - p[0], o.p[1] - p[1]) * k));
      const r = Math.max(4, Math.min(phone ? 11 : 13, near * 0.48));
      const fill = map.fill?.(c.code);
      return <circle key={c.code} data-code={c.code} className={`tiny-country ${kindOf(c.code) ?? ''}`} cx={p[0]} cy={p[1]} r={r / k} style={fill ? { fill } : undefined} />;
    });
  };
  const label = w(inGroup ? 'zoomBack' : 'zoomTiny');
  return (
    <Ctx.Provider value={ctx}>
      <div className="world-map">
        <AtlasMap
          key={continent}
          {...map}
          geometry={geo.geometry}
          context={geo.land}
          prefCodes={[continent]}
          noSatellite
          focus={inGroup ? { codes: [], boxes: [group.box], key: 'tiny' + continent, maxZoom: 14 } : focus}
          overlay={circles}
        />
        {group && (
          <button className={`world-tiny-btn${inGroup ? ' on' : ''}`} title={label} aria-label={label} aria-pressed={inGroup} onClick={() => (play('tap'), setZoomed(inGroup ? null : continent + focus.key))}>
            <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden>
              <circle cx="8" cy="8" r="5.5" />
              <circle cx="8" cy="8" r="1.2" fill="currentColor" />
            </svg>
          </button>
        )}
      </div>
    </Ctx.Provider>
  );
}
