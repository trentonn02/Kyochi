import { useEffect, useState } from 'react';
import { loadDB, type AtlasDB } from '../data/db';
import { ProgressStore } from '../srs/progress';
import { FactsDB } from '../facts/facts';
import { bootSettings, loadSettings, type Settings } from '../settings/settings';
import { requestPersistence } from '../storage/store';
import { initDesktop } from '../desktop/desktop';
import { initSync } from '../sync/sync';
import { setDayConfig } from '../srs/day';
import { AppProvider } from './context';
import { App } from './App';
import { STRINGS } from '../i18n/strings';

interface Loaded {
  db: AtlasDB;
  progress: ProgressStore;
  facts: FactsDB;
  settings: Settings;
}

export function Boot() {
  const [state, setState] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    (async () => {
      await initDesktop(); // desktop app: restore from / mirror to the progress file (no-op in a browser)
      const progress = new ProgressStore();
      const [db, facts, settings] = await Promise.all([loadDB(), FactsDB.load(), loadSettings(), progress.load()]);
      setDayConfig(settings.dayTimeZone, settings.dayStartHour); // before the daily snapshot and the first plans
      void requestPersistence();
      initSync(progress); // cloud sync (only does anything once signed in)
      if (import.meta.env.DEV) (window as any).__kyouchi = { db, progress, facts }; // debugging hook (dev only)
      setState({ db, progress, facts, settings });
    })().catch((e) => setError(String(e?.message ?? e)));
  }, []);
  if (error) return <div className="boot boot-error">{error}</div>;
  if (!state) {
    const s = STRINGS[bootSettings().lang];
    return (
      <div className="boot">
        <div className="boot-mark">郷知</div>
        <div className="boot-sub">{s.loading}</div>
      </div>
    );
  }
  return (
    <AppProvider db={state.db} progress={state.progress} facts={state.facts} initialSettings={state.settings}>
      <App />
    </AppProvider>
  );
}
