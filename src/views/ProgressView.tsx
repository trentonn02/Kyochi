// The Progress tab: learning statistics (Game Progress) or the personal Travel Log, switched at the top.
// Each view stays mounted once opened, so switching back keeps its scope, zoom and selection.
import { useState } from 'react';
import { useT } from '../app/context';
import { play } from '../sound/sound';
import { StatsView } from './StatsView';
import { TravelLogView } from './TravelLogView';

type Tab = 'game' | 'travel';
const KEY = 'kyouchi.progressTab';

export function ProgressView() {
  const t = useT();
  const [tab, setTabState] = useState<Tab>(() => {
    try {
      return localStorage.getItem(KEY) === 'travel' ? 'travel' : 'game';
    } catch {
      return 'game';
    }
  });
  const [built, setBuilt] = useState<Record<Tab, boolean>>({ game: tab === 'game', travel: tab === 'travel' });
  const setTab = (v: Tab) => {
    if (v === tab) return;
    play('tap');
    setTabState(v);
    setBuilt((b) => ({ ...b, [v]: true }));
    try {
      localStorage.setItem(KEY, v);
    } catch {
      /* ignore */
    }
  };
  return (
    <div className="progress-page">
      <div className="progress-tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'game'} className={tab === 'game' ? 'on' : ''} onClick={() => setTab('game')}>
          <svg width="15" height="15" viewBox="0 0 16 16" aria-hidden>
            {[5, 9, 3, 12].map((h, i) => <rect key={i} x={1 + i * 3.7} y={14 - h} width="2.6" height={h} rx="0.6" fill="currentColor" />)}
          </svg>
          {t('progressGame')}
        </button>
        <button role="tab" aria-selected={tab === 'travel'} className={'travel ' + (tab === 'travel' ? 'on' : '')} onClick={() => setTab('travel')}>
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden>
            <path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11Z" />
            <circle cx="12" cy="10" r="2.3" />
          </svg>
          {t('progressTravel')}
        </button>
      </div>
      <div className="progress-body">
        {built.game && (
          <div className="view-keep" hidden={tab !== 'game'}>
            <StatsView />
          </div>
        )}
        {built.travel && (
          <div className="view-keep" hidden={tab !== 'travel'}>
            <TravelLogView active={tab === 'travel'} />
          </div>
        )}
      </div>
    </div>
  );
}
