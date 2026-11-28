import { useEffect } from 'react';
import { navigate, useApp, useRoute, useT, type Route } from './context';
import { HomeView } from '../views/HomeView';
import { PrefectureView } from '../views/PrefectureView';
import { StudyView } from '../views/StudyView';
import { StatsView } from '../views/StatsView';
import { SettingsView } from '../views/SettingsView';
import { play } from '../sound/sound';

export function App() {
  const route = useRoute();
  const { progress, db, settings } = useApp();
  // one mastery snapshot per day (for the history chart), over all learning units
  useEffect(() => {
    const codes = db.units.filter((u) => u.kind !== 'unassigned').map((u) => u.code);
    void progress.snapshot(codes);
    const unsub = progress.subscribe(() => void progress.snapshot(codes));
    return () => {
      unsub();
    };
  }, [progress, db]);
  return (
    <div className={`app route-${route.name}`} data-lang={settings.lang}>
      <Ambient />
      <Nav route={route} />
      <main className="view">
        {route.name === 'home' && <HomeView />}
        {route.name === 'pref' && <PrefectureView code={route.code} unit={route.unit} key={route.code} />}
        {route.name === 'study' && <StudyView scopeParam={route.scope} />}
        {route.name === 'stats' && <StatsView />}
        {route.name === 'settings' && <SettingsView />}
      </main>
    </div>
  );
}

function Nav({ route }: { route: Route }) {
  const t = useT();
  const items: [Route['name'], string, Route][] = [
    ['home', t('navHome'), { name: 'home' }],
    ['study', t('navStudy'), { name: 'study' }],
    ['stats', t('navStats'), { name: 'stats' }],
    ['settings', t('navSettings'), { name: 'settings' }],
  ];
  const active = route.name === 'pref' ? 'home' : route.name;
  return (
    <header className="nav">
      <a className="brand" href="#/" onClick={(e) => (e.preventDefault(), navigate({ name: 'home' }))}>
        <span className="brand-mark">郷知</span>
        <span className="brand-roman">Kyouchi</span>
      </a>
      <nav>
        {items.map(([k, label, r]) => (
          <a key={k} href={'#/' + (k === 'home' ? '' : k)} className={active === k ? 'active' : ''} onClick={(e) => (e.preventDefault(), play('tap'), navigate(r))}>
            {label}
          </a>
        ))}
      </nav>
    </header>
  );
}

/** Very restrained ambient background: slow drifting light + a few motes. Disabled when animations are off. */
function Ambient() {
  const { settings } = useApp();
  return (
    <div className="ambient" aria-hidden data-anim={settings.animations}>
      <div className="ambient-glow a" />
      <div className="ambient-glow b" />
      {settings.animations === 'full' && (
        <div className="motes">
          {Array.from({ length: 14 }, (_, i) => (
            <span key={i} style={{ left: `${(i * 37) % 100}%`, animationDelay: `${-i * 7.3}s`, animationDuration: `${38 + ((i * 13) % 25)}s` }} />
          ))}
        </div>
      )}
    </div>
  );
}
