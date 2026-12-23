import { useEffect, useState } from 'react';
import { useT } from '../app/context';
import { loadWorld, type World } from './data';
import type { WorldPart } from './entry';
import { useW } from './strings';
import { WorldStats } from './WorldStats';
import { WorldStudy } from './WorldStudy';
import './world.css';

export function WorldView({ part, active }: { part: WorldPart; active: boolean }) {
  const t = useT();
  const w = useW();
  const [world, setWorld] = useState<World | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    loadWorld().then(setWorld, (e) => (console.error(e), setFailed(true)));
  }, []);
  if (!world) return <div className="map-loading">{failed ? w('failed') : t('loading')}</div>;
  return part === 'stats' ? <WorldStats world={world} /> : <WorldStudy world={world} active={active} />;
}
