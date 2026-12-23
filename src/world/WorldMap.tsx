// The main mode's map, given countries instead of municipalities: AtlasMap looks places up in the app context, so it
// runs inside a context holding world mode's database (and none of the Japan-only layers).
import { useEffect, useMemo, useState, type ComponentProps } from 'react';
import { Ctx, useApp, useT } from '../app/context';
import { usePhone } from '../app/install';
import { AtlasMap } from '../components/AtlasMap';
import type { UnitGeometry } from '../data/geometry';
import { loadContinentMap, type World } from './data';

type Props = Omit<ComponentProps<typeof AtlasMap>, 'geometry' | 'prefCodes' | 'overlay' | 'noSatellite' | 'context'> & { world: World; continent: string };

export function WorldMap({ world, continent, ...map }: Props) {
  const app = useApp();
  const t = useT();
  const phone = usePhone();
  const [geo, setGeo] = useState<UnitGeometry | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true;
    setGeo(null);
    setFailed(false);
    loadContinentMap(continent).then((g) => alive && setGeo(g), () => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, [continent]);
  const ctx = useMemo(
    () => ({ ...app, db: world.db, settings: { ...app.settings, showRivers: false, satellite: false, subprefBorders: false, includeTokyoIslands: true }, setSettings: () => {} }),
    [app, world]
  );
  const tiny = useMemo(() => world.countries(continent).filter((c) => c.tiny), [world, continent]);
  if (!geo) return <div className="map-loading">{failed ? t('loadFailed') : t('loading')}</div>;
  const kindOf = (code: string) => map.highlights?.filter((h) => h.code === code).pop()?.kind;
  return (
    <Ctx.Provider value={ctx}>
      <AtlasMap
        {...map}
        geometry={geo}
        prefCodes={[continent]}
        noSatellite
        // small island countries: a circle to see and tap
        overlay={(proj, k) =>
          tiny.map((c) => {
            const p = proj(c.label);
            const fill = map.fill?.(c.code);
            return p && <circle key={c.code} data-code={c.code} className={`tiny-country ${kindOf(c.code) ?? ''}`} cx={p[0]} cy={p[1]} r={(phone ? 11 : 13) / k} style={fill ? { fill } : undefined} />;
          })
        }
      />
    </Ctx.Provider>
  );
}
