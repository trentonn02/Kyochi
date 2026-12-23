import { useEffect, useState } from 'react';
import { useT } from '../app/context';
import { CONTINENTS, DEFAULT_CONTINENT, loadWorld, type ContinentId, type World } from './data';
import type { WorldPart } from './entry';
import { useW } from './strings';
import { WorldStats } from './WorldStats';
import { WorldStudy } from './WorldStudy';
import './world.css';

const LS = 'kyouchi.world.continent';
function savedContinent(): ContinentId {
  try {
    const id = localStorage.getItem(LS);
    const c = CONTINENTS.find((x) => x.id === id && x.ready);
    if (c) return c.id;
  } catch {
    /* ignore */
  }
  return DEFAULT_CONTINENT;
}

export function WorldView({ part }: { part: WorldPart }) {
  const t = useT();
  const w = useW();
  const [world, setWorld] = useState<World | null>(null);
  const [failed, setFailed] = useState(false);
  // the continent chosen last, on both screens
  const [continent, setContinent] = useState(savedContinent);
  const choose = (id: ContinentId) => {
    setContinent(id);
    try {
      localStorage.setItem(LS, id);
    } catch {
      /* ignore */
    }
  };
  useEffect(() => {
    loadWorld().then(setWorld, (e) => (console.error(e), setFailed(true)));
  }, []);
  if (!world) return <div className="map-loading">{failed ? w('failed') : t('loading')}</div>;
  return part === 'stats' ? <WorldStats world={world} continent={continent} onContinent={choose} /> : <WorldStudy world={world} continent={continent} onContinent={choose} />;
}
