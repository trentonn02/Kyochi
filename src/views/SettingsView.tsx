import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { deviceTimeZone, nextDayStart } from '../srs/day';
import { isDesktop, openDataFolder, openReleasesPage, progressFilePath, saveProgressFile } from '../desktop/desktop';
import { checkForUpdates, currentVersion, installUpdate, useUpdates } from '../desktop/updates';
import { useApp, useT } from '../app/context';
import type { Category } from '../data/types';
import { ScopePicker } from '../components/ScopePicker';
import { exportAll, importAll, clearAll, deleteMeta } from '../storage/store';
import { OTHERS_KEY, reloadStudyTime } from '../stats/studyTime';
import { cancelDesktopSignIn, eraseCloudProgress, signIn, signOut, syncNow, syncState, useSync } from '../sync/sync';
import { formatReading } from '../i18n/kana';
import { DEFAULT_SETTINGS, SIDE_WIDTH_DEFAULT, SIDE_WIDTH_RANGE, STROKE_RANGE, type Settings } from '../settings/settings';
import { ThemeEditor } from '../components/ThemeEditor';
import { PrefReviewList, ReviewLimits } from '../components/ReviewLimits';
import { AppearanceControls } from '../components/AppearanceControls';
import { play } from '../sound/sound';
import { worldStore } from '../world/store';
import { resyncAll } from '../world/sync';
import { useW } from '../world/strings';
import { promptInstall, useInstall, useNarrow } from '../app/install';
import { cleanName, formatCode, MAX_NAME, newProfileCode } from '../social/profile';
import { copyText } from '../social/ProfileBadge';

export function SettingsView() {
  const { settings, setSettings, progress, db } = useApp();
  const t = useT();
  const fileRef = useRef<HTMLInputElement>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => setSettings({ ...settings, [k]: v });
  const sample = db.unit('01101')!; // 札幌市中央区 → preview of furigana formatting
  const tokyo = db.pref('13')!;
  const fo = { script: settings.furiganaScript, longVowelMark: settings.longVowelMark };
  // the layout options (side, floating card, panel width) only apply to wide screens
  const narrow = useNarrow();
  const w = useW();

  // collapsed sections (remembered on this device); the jump bar opens a section and scrolls to it
  const [collapsed, setCollapsed] = useState<Set<string>>(loadCollapsed);
  const setOpen = (id: string, open: boolean) => {
    const next = new Set(collapsed);
    if (open) next.delete(id);
    else next.add(id);
    setCollapsed(next);
    try {
      localStorage.setItem(COLLAPSE_KEY, JSON.stringify([...next]));
    } catch {
      /* ignore */
    }
  };
  const sec = (id: string) => ({ id, open: !collapsed.has(id), onToggle: () => (play('tap'), setOpen(id, collapsed.has(id))) });
  const sections: [string, string][] = [
    ['general', t('secGeneral')],
    ['learn', t('secStudy')],
    ['maps', t('secMaps')],
    ['look', t('secLook')],
    ['app', t('secApp')],
    ['data', t('secData')],
  ];
  const jump = (id: string) => {
    play('tap');
    if (collapsed.has(id)) setOpen(id, true);
    requestAnimationFrame(() => document.getElementById(`set-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  };

  return (
    <div className="settings-view enter">
      <div className="settings-inner">
        <h1 className="lobby-title">{t('settingsTitle')}</h1>
        <nav className="set-jump" aria-label={t('settingsTitle')}>
          {sections.map(([id, title]) => (
            <button key={id} onClick={() => jump(id)}>
              {title}
            </button>
          ))}
        </nav>

        {/* ---------------- general: language, names, sound, motion ---------------- */}
        <Section {...sec('general')} title={t('secGeneral')}>
          <Group title={t('language')}>
            <Seg value={settings.lang} options={[['ja', '日本語'], ['en', 'English']]} onChange={(v) => set('lang', v)} />
          </Group>

          <Group title={t('groupNames')}>
            <Row label={t('furigana')}>
              <Seg value={settings.furigana ? 'on' : 'off'} options={[['on', t('furiganaOn')], ['off', t('furiganaOff')]]} onChange={(v) => set('furigana', v === 'on')} />
            </Row>
            <Row label={t('furiganaScript')}>
              <Seg value={settings.furiganaScript} options={[['hiragana', t('script_hiragana')], ['katakana', t('script_katakana')], ['romaji', t('script_romaji')]]} onChange={(v) => set('furiganaScript', v)} />
            </Row>
            <Row label={t('longVowel')}>
              <Toggle on={settings.longVowelMark} onChange={(v) => set('longVowelMark', v)} />
            </Row>
            <div className="preview" lang="ja">
              <ruby>東京<rt>{formatReading(tokyo.stemKana, fo)}</rt></ruby>
              <ruby>都<rt>{formatReading(tokyo.suffixKana, fo)}</rt></ruby>
              <span className="muted"> / </span>
              <ruby>札幌<rt>{formatReading('さっぽろ', fo)}</rt></ruby>
              <ruby>市<rt>{formatReading('し', fo)}</rt></ruby>
              <ruby>中央<rt>{formatReading(sample.stemKana!, fo)}</rt></ruby>
              <ruby>区<rt>{formatReading(sample.suffixKana!, fo)}</rt></ruby>
            </div>
            <Row label={t('showEnglish')}>
              <Toggle on={settings.showEnglish} onChange={(v) => set('showEnglish', v)} />
            </Row>
          </Group>

          <Group title={t('sound')}>
            <Row label={t('soundEffects')}>
              <Toggle on={settings.sound} onChange={(v) => { set('sound', v); if (v) setTimeout(() => play('correct'), 50); }} />
            </Row>
            <Row label={`${t('volume')}: ${Math.round(settings.soundVolume * 100)}%`}>
              <input type="range" min={0.1} max={1} step={0.05} value={settings.soundVolume} disabled={!settings.sound}
                onChange={(e) => set('soundVolume', Number(e.target.value))} onPointerUp={() => play('select')} />
            </Row>
          </Group>

          <Group title={t('animations')}>
            <Seg value={settings.animations} options={[['full', t('anim_full')], ['reduced', t('anim_reduced')], ['off', t('anim_off')]]} onChange={(v) => set('animations', v)} />
          </Group>
        </Section>

        {/* ---------------- study: daily limits, what is asked, how questions behave ---------------- */}
        <Section {...sec('learn')} title={t('secStudy')}>
          <Group title={t('review')}>
            <ReviewLimits />
            <p className="muted small">{t('rlDefaultsNote')}</p>
            <PrefReviewList />
          </Group>

          <Group title={t('groupQuestions')}>
            <Row label={t('reviewAutoZoom')}>
              <Toggle on={settings.reviewAutoZoom} onChange={(v) => set('reviewAutoZoom', v)} />
            </Row>
            <p className="muted small">{t('reviewAutoZoomNote')}</p>
            <Row label={t('funFactsSetting')}>
              <Toggle on={settings.funFacts} onChange={(v) => set('funFacts', v)} />
            </Row>
          </Group>

          <Group title={w('mode')}>
            <Row label={w('setting')}>
              <Toggle on={settings.worldMode} onChange={(v) => set('worldMode', v)} />
            </Row>
            <Row label={w('tinySetting')}>
              <Toggle on={settings.worldTiny} onChange={(v) => set('worldTiny', v)} />
            </Row>
            <Row label={w('projection')}>
              <Seg value={settings.worldProjection} options={[['equal', w('equalArea')], ['mercator', w('mercator')]]} onChange={(v) => set('worldProjection', v)} />
            </Row>
            <p className="muted small">{w('projectionNote')}</p>
            <Row label={w('spellingSetting')}>
              <Toggle on={settings.worldSpelling} onChange={(v) => set('worldSpelling', v)} />
            </Row>
            <p className="muted small">{w('spellingNote')}</p>
          </Group>

          <Group title={t('defaultScope')}>
            <ScopePicker scope={settings.defaultScope} onChange={(s) => set('defaultScope', s)} />
          </Group>

          <Group title={t('categories')}>
            {(['city', 'town', 'village', 'specialWard', 'cityWard'] as Category[]).map((k) => (
              <Row key={k} label={t(`cat_${k}` as any)}>
                <Toggle on={settings.categories[k]} onChange={(v) => set('categories', { ...settings.categories, [k]: v })} />
              </Row>
            ))}
            <Row label={t('includeNorthern')}>
              <Toggle on={settings.includeNorthern} onChange={(v) => set('includeNorthern', v)} />
            </Row>
            <Row label={t('includeTokyoIslands')}>
              <Toggle on={settings.includeTokyoIslands} onChange={(v) => set('includeTokyoIslands', v)} />
            </Row>
            <p className="muted small">{t('categoriesNote')}</p>
          </Group>
        </Section>

        {/* ---------------- maps: names, borders, aerial photos ---------------- */}
        <Section {...sec('maps')} title={t('secMaps')}>
          <Group title={t('groupPlaceNames')}>
            <Row label={t('mapLabels')}>
              <Seg value={settings.mapLabels} options={[['auto', t('labels_auto')], ['all', t('labels_all')], ['none', t('labels_none')]]} onChange={(v) => set('mapLabels', v)} />
            </Row>
            <div className="set-row">
              <span>
                {t('mapLabelScale')}: {Math.round(settings.mapLabelScale * 100)}%
              </span>
              <input type="range" min={0.6} max={1.8} step={0.05} value={settings.mapLabelScale} onChange={(e) => set('mapLabelScale', Number(e.target.value))} />
            </div>
          </Group>

          <Group title={t('groupWater')}>
            <label className="set-row check-row">
              <span>
                {t('showRivers')}
                <small className="muted block">{t('showRiversNote')}</small>
              </span>
              <input type="checkbox" checked={settings.showRivers} onChange={(e) => set('showRivers', e.target.checked)} />
            </label>
            <div className={`set-row ${settings.showRivers ? '' : 'disabled'}`}>
              <span>
                {t('riverOpacity')}: {Math.round(settings.riverOpacity * 100)}%
              </span>
              <input type="range" min={0.1} max={1} step={0.05} value={settings.riverOpacity} disabled={!settings.showRivers} onChange={(e) => set('riverOpacity', Number(e.target.value))} />
            </div>
          </Group>

          <Group title={t('outlines')}>
            <div className="outline-block">
              <Row label={t('studyContext')}>
                <Toggle on={settings.studyContext} onChange={(v) => set('studyContext', v)} />
              </Row>
              <div className={`set-row ${settings.studyContext ? '' : 'disabled'}`}>
                <span>
                  {t('contextOpacity')}: {Math.round(settings.contextOpacity * 100)}%
                </span>
                <input type="range" min={0} max={1} step={0.05} value={settings.contextOpacity} disabled={!settings.studyContext} onChange={(e) => set('contextOpacity', Number(e.target.value))} />
              </div>
            </div>
            <div className="outline-block">
              <Row label={t('borders')}>
                <Toggle on={settings.borderLines} onChange={(v) => set('borderLines', v)} />
              </Row>
              <div className={`set-row ${settings.borderLines ? '' : 'disabled'}`}>
                <span>
                  {t('lineWidth')}: {Math.round(settings.borderStroke * 100)}%
                </span>
                <input type="range" min={STROKE_RANGE[0]} max={STROKE_RANGE[1]} step={0.05} value={settings.borderStroke} disabled={!settings.borderLines} onChange={(e) => set('borderStroke', Number(e.target.value))} />
              </div>
            </div>
            <div className="outline-block">
              <div className={`set-row ${settings.borderLines ? '' : 'disabled'}`}>
                <span>{t('borderColor')}</span>
                <input type="color" value={settings.borderColor} disabled={!settings.borderLines} onChange={(e) => set('borderColor', e.target.value)} />
              </div>
              <div className={`set-row ${settings.borderLines ? '' : 'disabled'}`}>
                <span>{t('prefBorderColor')}</span>
                <input type="color" value={settings.prefBorderColor} disabled={!settings.borderLines} onChange={(e) => set('prefBorderColor', e.target.value)} />
              </div>
              <label className={`set-row check-row ${settings.borderLines ? '' : 'disabled'}`}>
                <span>
                  {t('subprefBorders')}
                  <small className="muted block">{t('subprefBordersNote')}</small>
                </span>
                <input type="checkbox" checked={settings.subprefBorders} disabled={!settings.borderLines} onChange={(e) => set('subprefBorders', e.target.checked)} />
              </label>
            </div>
            <p className="muted small">{t('outlinesNote')}</p>
            {(settings.borderStroke !== 1 || !settings.borderLines || settings.contextOpacity !== DEFAULT_SETTINGS.contextOpacity || settings.borderColor !== DEFAULT_SETTINGS.borderColor || settings.prefBorderColor !== DEFAULT_SETTINGS.prefBorderColor) && (
              <button className="btn ghost" onClick={() => setSettings({ ...settings, borderStroke: 1, borderLines: true, contextOpacity: DEFAULT_SETTINGS.contextOpacity, borderColor: DEFAULT_SETTINGS.borderColor, prefBorderColor: DEFAULT_SETTINGS.prefBorderColor })}>
                {t('resetDefault')}
              </button>
            )}
          </Group>

          <Group title={t('satelliteGroup')}>
            <div className="outline-block">
              <Row label={t('satellite')}>
                <Toggle on={settings.satellite} onChange={(v) => set('satellite', v)} />
              </Row>
              <div className={`set-row ${settings.satellite ? '' : 'disabled'}`}>
                <span>
                  {t('satelliteFill')}: {Math.round(settings.satelliteFill * 100)}%
                </span>
                <input type="range" min={0} max={0.8} step={0.05} value={settings.satelliteFill} disabled={!settings.satellite} onChange={(e) => set('satelliteFill', Number(e.target.value))} />
              </div>
              <div className={`set-row ${settings.satellite ? '' : 'disabled'}`}>
                <span>
                  {t('satelliteDim')}: {Math.round(settings.satelliteDim * 100)}%
                </span>
                <input type="range" min={0} max={0.8} step={0.05} value={settings.satelliteDim} disabled={!settings.satellite} onChange={(e) => set('satelliteDim', Number(e.target.value))} />
              </div>
              <Row label={t('satelliteFixed')}>
                <Toggle on={settings.satelliteFixed} onChange={(v) => set('satelliteFixed', v)} />
              </Row>
            </div>
            <div className="outline-block">
              <div className={`set-row ${settings.satellite && settings.borderLines ? '' : 'disabled'}`}>
                <span>{t('satBorderColor')}</span>
                <input type="color" value={settings.satBorderColor} disabled={!settings.borderLines} onChange={(e) => set('satBorderColor', e.target.value)} />
              </div>
              <div className={`set-row ${settings.satellite && settings.borderLines ? '' : 'disabled'}`}>
                <span>{t('satPrefBorderColor')}</span>
                <input type="color" value={settings.satPrefBorderColor} disabled={!settings.borderLines} onChange={(e) => set('satPrefBorderColor', e.target.value)} />
              </div>
              {(settings.satBorderColor !== DEFAULT_SETTINGS.satBorderColor || settings.satPrefBorderColor !== DEFAULT_SETTINGS.satPrefBorderColor) && (
                <button className="btn ghost" onClick={() => setSettings({ ...settings, satBorderColor: DEFAULT_SETTINGS.satBorderColor, satPrefBorderColor: DEFAULT_SETTINGS.satPrefBorderColor })}>
                  {t('resetDefault')}
                </button>
              )}
            </div>
            <p className="muted small">{t('satelliteNote')}</p>
          </Group>
        </Section>

        {/* ---------------- appearance: colors, study screen layout, main menu ---------------- */}
        <Section {...sec('look')} title={t('secLook')}>
          <Group title={t('theme')}>
            <ThemeEditor />
          </Group>

          {!narrow && (
            <Group title={t('layout')}>
              <Row label={t('studyFloat')}>
                <Toggle on={settings.studyFloat} onChange={(v) => set('studyFloat', v)} />
              </Row>
              <p className="muted small">{t('studyFloatNote')}</p>
              {settings.studyFloat && settings.floatBox && (
                <button className="btn ghost" onClick={() => set('floatBox', null)}>
                  {t('floatReset')}
                </button>
              )}
              <Row label={t('studySide')}>
                <Seg value={settings.studySide} options={[['left', t('sideLeft')], ['right', t('sideRight')]]} onChange={(v) => set('studySide', v)} />
              </Row>
              <Row label={`${t('sideWidth')}: ${Math.round((settings.sideWidth / SIDE_WIDTH_DEFAULT) * 100)}%`}>
                <input type="range" min={SIDE_WIDTH_RANGE[0]} max={SIDE_WIDTH_RANGE[1]} step={10} value={settings.sideWidth} onChange={(e) => set('sideWidth', Number(e.target.value))} />
              </Row>
              {settings.sideWidth !== SIDE_WIDTH_DEFAULT && (
                <button className="btn ghost" onClick={() => set('sideWidth', SIDE_WIDTH_DEFAULT)}>
                  {t('resetDefault')}
                </button>
              )}
            </Group>
          )}

          <Group title={t('groupMenu')}>
            <AppearanceControls />
          </Group>
        </Section>

        {/* ---------------- sync, updates, install ---------------- */}
        <Section {...sec('app')} title={t('secApp')}>
          <Group title={t('syncTitle')}>
            <SyncPanel />
          </Group>

          <Group title={t('profileTitle')}>
            <ProfileSettings />
          </Group>

          <Group title={t('dayTitle')}>
            <DayStartSetting />
          </Group>

          {isDesktop && (
            <Group title={t('updates')}>
              <UpdatesPanel autoCheck={settings.autoCheckUpdates} onAutoCheck={(v) => set('autoCheckUpdates', v)} />
            </Group>
          )}

          {!isDesktop && (
            <Group title={t('installTitle')}>
              <InstallPanel />
            </Group>
          )}
        </Section>

        {/* ---------------- data: backup, restore, reset, about ---------------- */}
        <Section {...sec('data')} title={t('secData')}>
          <Group title={t('data')}>
            <div className="row-gap">
              <button
                className="btn"
                onClick={async () => {
                  const data = { ...(await exportAll()), world: await worldStore.backup() };
                  const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
                  const a = document.createElement('a');
                  a.href = URL.createObjectURL(blob);
                  a.download = `kyochi-progress-${new Date().toISOString().slice(0, 10)}.json`;
                  a.click();
                  URL.revokeObjectURL(a.href);
                }}
              >
                {t('exportData')}
              </button>
              <button className="btn" onClick={() => fileRef.current?.click()}>
                {t('importData')}
              </button>
              <input
                ref={fileRef}
                type="file"
                accept="application/json"
                hidden
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  if (!f) return;
                  try {
                    const data = JSON.parse(await f.text());
                    // world mode first: importing the rest starts a sync. (Older files have no world mode data: it stays as it is.)
                    if (data?.app === 'kyouchi' && data.world) {
                      await worldStore.restore(data.world);
                      resyncAll();
                    }
                    await importAll(data);
                    reloadStudyTime();
                    await progress.reload();
                    setMsg(t('importDone'));
                  } catch (err) {
                    setMsg(String(err));
                  }
                }}
              />
              <button
                className="btn ghost danger"
                onClick={async () => {
                  const signedIn = !!syncState().user;
                  if (!confirm(t(signedIn ? 'resetConfirmSync' : 'resetConfirm'))) return;
                  if (signedIn) {
                    try {
                      await eraseCloudProgress(); // first, so nothing gets synced back
                    } catch (err) {
                      setMsg(t('syncError', { e: String(err) }));
                      return;
                    }
                  }
                  await clearAll();
                  await worldStore.erase();
                  await deleteMeta('studyTime'); // study time is part of the learning record (notes are kept)
                  await deleteMeta(OTHERS_KEY);
                  reloadStudyTime();
                  await progress.reload();
                }}
              >
                {t('resetData')}
              </button>
            </div>
            {msg && <p className="small">{msg}</p>}
            {isDesktop && <DesktopFile onMsg={setMsg} />}
          </Group>

          <Group title={t('about')}>
            <p className="small muted about">{t('aboutBody')}</p>
            {isDesktop && <AppVersion />}
            <p className="small muted">
              {db.meta.source} · {db.meta.readingsSource}
            </p>
          </Group>
        </Section>
      </div>
    </div>
  );
}

// ---------- collapsible sections (the collapsed ones are remembered on this device) ----------
const COLLAPSE_KEY = 'kyouchi.settingsCollapsed';
function loadCollapsed(): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(COLLAPSE_KEY) ?? '[]'));
  } catch {
    return new Set();
  }
}
function Section({ id, title, open, onToggle, children }: { id: string; title: string; open: boolean; onToggle: () => void; children: ReactNode }) {
  return (
    <section className={`set-sec ${open ? 'open' : 'closed'}`} id={`set-${id}`}>
      <h2 className="set-section">
        <button className="set-section-toggle" onClick={onToggle} aria-expanded={open} aria-controls={`sec-${id}`}>
          <span>{title}</span>
          <span className="chev" aria-hidden>
            ▾
          </span>
        </button>
      </h2>
      {open && <div id={`sec-${id}`}>{children}</div>}
    </section>
  );
}

/** Google sign-in and cloud sync status. */
function SyncPanel() {
  const t = useT();
  const { settings } = useApp();
  const s = useSync();
  const [, tick] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => tick((n) => n + 1), 30_000); // keep "last synced" fresh
    return () => clearInterval(id);
  }, []);
  const when = (ms: number) => {
    const min = Math.round((Date.now() - ms) / 60_000);
    if (min < 1) return settings.lang === 'ja' ? 'たった今' : 'just now';
    if (min < 60) return settings.lang === 'ja' ? `${min}分前` : `${min} min ago`;
    return new Date(ms).toLocaleString(settings.lang === 'ja' ? 'ja-JP' : 'en-GB', { dateStyle: 'medium', timeStyle: 'short' });
  };

  if (!s.user) {
    return (
      <div className="sync-panel">
        <p className="small">{t('syncIntro')}</p>
        {s.phase === 'signingIn' ? (
          <>
            <p className="small">{isDesktop ? t('syncBrowserWait') : t('syncSigningIn')}</p>
            {isDesktop && (
              <button className="btn ghost" onClick={cancelDesktopSignIn}>
                {t('syncCancel')}
              </button>
            )}
          </>
        ) : (
          <button className="btn primary" disabled={s.phase === 'loading'} onClick={() => void signIn()}>
            {t('syncSignIn')}
          </button>
        )}
        {s.error && <p className="small danger-text">{t('syncError', { e: s.error })}</p>}
      </div>
    );
  }
  return (
    <div className="sync-panel">
      <div className="set-row">
        <span>{t('syncSignedInAs', { who: s.user.email ?? s.user.name ?? '—' })}</span>
        <span className="row-gap">
          <button className="btn" disabled={s.phase === 'syncing'} onClick={() => void syncNow()}>
            {t('syncNow')}
          </button>
          <button
            className="btn ghost"
            onClick={() => {
              if (confirm(t('syncSignOutConfirm'))) void signOut();
            }}
          >
            {t('syncSignOut')}
          </button>
        </span>
      </div>
      <p className="small muted">
        {s.phase === 'syncing' ? t('syncSyncing') : s.lastSync ? t('syncLast', { t: when(s.lastSync) }) : t('syncNever')}
      </p>
      {s.phase === 'error' && <p className="small danger-text">{s.error === 'offline' ? t('syncOffline') : t('syncError', { e: s.error ?? '' })}</p>}
      <p className="small muted">{t('syncNote')}</p>
    </div>
  );
}

/** Web version: install as a home-screen app (Android Chrome, desktop Chrome/Edge). */
function InstallPanel() {
  const t = useT();
  const state = useInstall();
  return (
    <div className="install-panel">
      {state === 'installed' ? (
        <p className="small">{t('installDone')}</p>
      ) : (
        <>
          <p className="muted small">{t('installIntro')}</p>
          {state === 'available' ? (
            <button className="btn primary" onClick={() => void promptInstall()}>
              {t('installButton')}
            </button>
          ) : (
            <p className="small">{t('installManual')}</p>
          )}
        </>
      )}
    </div>
  );
}

function AppVersion() {
  const u = useUpdates();
  useEffect(() => {
    void currentVersion();
  }, []);
  return <p className="small muted">郷知 Kyōchi {u.current ?? ''}</p>;
}

/** An update that this copy can't verify (new signing key): ask for a one-time manual reinstall. */
export function ManualReinstall() {
  const t = useT();
  return (
    <div className="update-card">
      <p className="small">{t('updManual')}</p>
      <button className="btn primary" onClick={() => void openReleasesPage()}>
        {t('updManualOpen')}
      </button>
    </div>
  );
}

/** Desktop app only: current version, check for updates, install. */
function UpdatesPanel({ autoCheck, onAutoCheck }: { autoCheck: boolean; onAutoCheck: (v: boolean) => void }) {
  const t = useT();
  const u = useUpdates();
  useEffect(() => {
    void currentVersion();
  }, []);
  const busy = u.status === 'checking' || u.status === 'downloading' || u.status === 'installing';
  return (
    <div className="updates">
      <div className="set-row">
        <span>{t('updCurrent', { v: u.current ?? '…' })}</span>
        <button className="btn" disabled={busy} onClick={() => void checkForUpdates()}>
          {t('updCheck')}
        </button>
      </div>
      {u.status === 'checking' && <p className="small muted">{t('updChecking')}</p>}
      {u.status === 'none' && <p className="small">{t('updNone')} ✓</p>}
      {u.status === 'error' && !u.manual && <p className="small danger-text">{t('updError', { e: u.error ?? '' })}</p>}
      {u.status === 'error' && u.manual && <ManualReinstall />}
      {(u.status === 'available' || u.status === 'downloading' || u.status === 'installing') && (
        <div className="update-card">
          <div className="update-title">{t('updAvailable', { v: u.version ?? '' })}</div>
          {u.notes && (
            <>
              <div className="small muted">{t('updWhatsNew')}</div>
              <pre className="update-notes small">{u.notes}</pre>
            </>
          )}
          {u.status === 'available' ? (
            <button className="btn primary" onClick={() => void installUpdate()}>
              {t('updInstall')}
            </button>
          ) : (
            <>
              <div className="update-progress">
                <span style={{ width: `${Math.round((u.progress ?? 0.05) * 100)}%` }} />
              </div>
              <p className="small">{u.status === 'installing' ? t('updInstalling') : t('updDownloading', { pct: u.progress != null ? Math.round(u.progress * 100) + '%' : '…' })}</p>
            </>
          )}
          <p className="small muted">{t('updNote')}</p>
        </div>
      )}
      <div className="set-row">
        <span>{t('updAutoCheck')}</span>
        <Toggle on={autoCheck} onChange={onAutoCheck} />
      </div>
    </div>
  );
}

/** Desktop app only: where the auto-saved progress file lives. */
function DesktopFile({ onMsg }: { onMsg: (m: string) => void }) {
  const t = useT();
  const [path, setPath] = useState<string>('');
  useEffect(() => {
    progressFilePath().then(setPath, () => setPath('—'));
  }, []);
  return (
    <div className="desktop-file">
      <div className="small">{t('progressFile')}</div>
      <code className="small path">{path}</code>
      <div className="row-gap">
        <button className="btn ghost" onClick={() => void openDataFolder()}>
          {t('openFolder')}
        </button>
        <button className="btn ghost" onClick={() => saveProgressFile().then(() => onMsg(t('saved')), (e) => onMsg(String(e)))}>
          {t('saveNow')}
        </button>
      </div>
      <p className="muted small">{t('progressFileNote')}</p>
    </div>
  );
}

/** "Asia/Tokyo · JST (UTC+9)": a zone with its short name and current offset. */
function zoneLabel(z: string): string {
  const part = (style: 'short' | 'shortOffset') => {
    try {
      return new Intl.DateTimeFormat('en-US', { timeZone: z, timeZoneName: style }).formatToParts(Date.now()).find((p) => p.type === 'timeZoneName')?.value ?? '';
    } catch {
      return '';
    }
  };
  const short = part('short'), off = part('shortOffset').replace('GMT', 'UTC');
  const abbr = z === 'Asia/Tokyo' ? 'JST' : short && !/^(GMT|UTC)/.test(short) ? short : '';
  return `${z.replace(/_/g, ' ')}${abbr ? ` · ${abbr}` : ''}${off ? ` (${off === 'UTC' ? 'UTC±0' : off})` : ''}`;
}

/** Time zone and hour at which the study day starts (daily limits reset, "today" moves on). Synced between devices. */
/** Social: the name and code others use to find this learner, and what the shared profile includes. */
function ProfileSettings() {
  const { settings, setSettings } = useApp();
  const t = useT();
  const s = useSync();
  const [name, setName] = useState(settings.profileName);
  useEffect(() => setName(settings.profileName), [settings.profileName]);
  const [copied, setCopied] = useState(false);
  const code = settings.profileCode;
  // a code is made the first time it's needed (a name is set, or sharing is switched on), then kept
  const withCode = (s2: Settings): Settings => (s2.profileCode ? s2 : { ...s2, profileCode: newProfileCode() });
  const saveName = () => {
    const n = cleanName(name);
    setName(n);
    if (n !== settings.profileName) setSettings(withCode({ ...settings, profileName: n }));
  };
  const copy = () => {
    void copyText(code).then((ok) => {
      if (!ok) return;
      play('tap');
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    });
  };
  return (
    <div className="profile-settings">
      <Row label={t('profileName')}>
        <input
          className="input"
          value={name}
          maxLength={MAX_NAME}
          placeholder={t('profileNamePlaceholder')}
          onChange={(e) => setName(e.target.value)}
          onBlur={saveName}
          onKeyDown={(e) => e.key === 'Enter' && (e.currentTarget as HTMLInputElement).blur()}
        />
      </Row>
      <Row label={t('profileCode')}>
        {code ? (
          <span className="row-gap">
            <code className="profile-code">{formatCode(code)}</code>
            <button className="btn ghost small-btn" onClick={copy}>
              {copied ? t('copied') : t('copy')}
            </button>
          </span>
        ) : (
          <span className="muted small">{t('profileCodeNone')}</span>
        )}
      </Row>
      <Row label={t('shareProfile')}>
        <Toggle on={settings.shareProfile} onChange={(v) => setSettings(withCode({ ...settings, shareProfile: v }))} />
      </Row>
      {settings.shareProfile && (
        <>
          <Row label={t('shareProgress')}>
            <Toggle on={settings.shareProgress} onChange={(v) => setSettings({ ...settings, shareProgress: v })} />
          </Row>
          <Row label={t('shareTravel')}>
            <Toggle on={settings.shareTravel} onChange={(v) => setSettings({ ...settings, shareTravel: v })} />
          </Row>
          {!s.user ? (
            <p className="small danger-text">{t('shareNeedsSync')}</p>
          ) : s.profileError ? (
            <p className="small danger-text">{s.profileError === 'permission' ? t('sharePermission') : t('shareError', { e: s.profileError })}</p>
          ) : (
            <p className="small muted">{t('shareLive')}</p>
          )}
        </>
      )}
      <p className="small muted">{t('profileNote')}</p>
    </div>
  );
}

function DayStartSetting() {
  const { settings, setSettings } = useApp();
  const t = useT();
  const device = deviceTimeZone();
  // Tokyo and UTC first, then every zone the browser knows (labels built once)
  const zones = useMemo(() => {
    const all: string[] = (Intl as any).supportedValuesOf?.('timeZone') ?? ['UTC', 'Asia/Tokyo', device];
    return [...new Set(['Asia/Tokyo', 'UTC', ...all])].map((z) => [z, zoneLabel(z)] as const);
  }, [device]);
  const hh = (h: number) => `${h}:00`;
  return (
    <>
      <Row label={t('dayTimeZone')}>
        <select className="select" value={settings.dayTimeZone} onChange={(e) => setSettings({ ...settings, dayTimeZone: e.target.value })}>
          <option value="">{t('dayTzDevice', { tz: zoneLabel(device) })}</option>
          {zones.map(([z, label]) => (
            <option key={z} value={z}>
              {label}
            </option>
          ))}
        </select>
      </Row>
      <Row label={t('dayStartHour')}>
        <select className="select" value={settings.dayStartHour} onChange={(e) => setSettings({ ...settings, dayStartHour: Number(e.target.value) })}>
          {Array.from({ length: 24 }, (_, h) => (
            <option key={h} value={h}>
              {hh(h)}
            </option>
          ))}
        </select>
      </Row>
      <p className="muted small">{t('dayNote', { at: new Date(nextDayStart()).toLocaleString(settings.lang === 'ja' ? 'ja-JP' : 'en-US', { weekday: 'short', hour: 'numeric', minute: '2-digit' }) })}</p>
    </>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="set-group">
      <h3>{title}</h3>
      <div className="set-body">{children}</div>
    </section>
  );
}
function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="set-row">
      <span>{label}</span>
      {children}
    </div>
  );
}
function Seg<T extends string>({ value, options, onChange }: { value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div className="seg">
      {options.map(([v, l]) => (
        <button key={v} className={value === v ? 'on' : ''} onClick={() => onChange(v)}>
          {l}
        </button>
      ))}
    </div>
  );
}
function Toggle({ on, onChange }: { on: boolean; onChange: (v: boolean) => void }) {
  return (
    <button className={`toggle ${on ? 'on' : ''}`} role="switch" aria-checked={on} onClick={() => onChange(!on)}>
      <span />
    </button>
  );
}
