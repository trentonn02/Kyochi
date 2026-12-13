// Social: add people by their profile code, and look at their shared progress / travel log (read-only).
import { useEffect, useMemo, useState } from 'react';
import { navigate, useApp, useT } from '../app/context';
import { play } from '../sound/sound';
import { useSync } from '../sync/sync';
import { cleanName, formatCode, parseCode, SharedProgress, SharedTravel, type ProfileCard } from '../social/profile';
import { ProfileBadge, ProfileIcon, SocialIcon, TravelIcon } from '../social/ProfileBadge';
import type { FetchedProfile } from '../social/cloud';
import { StatsView } from './StatsView';
import { TierMedal } from '../components/TierMedal';
import { TIERS } from '../srs/tiers';
import { loadSelfFeed, mergeFeeds, onSelfFeed, type FeedEvent } from '../social/milestones';
import { TravelLogView } from './TravelLogView';

type Loaded = { state: 'loading' } | { state: 'missing' } | { state: 'error'; message: string } | { state: 'ok'; profile: FetchedProfile };

// profiles fetched this session (switching between someone's progress and travel log doesn't fetch again)
const cache = new Map<string, { at: number; profile: FetchedProfile | null }>();
const FRESH_MS = 60_000;

async function loadProfile(code: string, force = false): Promise<FetchedProfile | null> {
  const hit = cache.get(code);
  if (hit && !force && Date.now() - hit.at < FRESH_MS) return hit.profile;
  const { fetchProfile } = await import('../social/cloud');
  const profile = await fetchProfile(code);
  cache.set(code, { at: Date.now(), profile });
  return profile;
}

/** Put a profile in the session cache (development: try the friend screens without the cloud). */
export function primeProfile(code: string, profile: FetchedProfile | null) {
  cache.set(code, { at: Date.now(), profile });
}

function errorText(e: any, t: ReturnType<typeof useT>): string {
  if (!navigator.onLine) return t('syncOffline');
  return e?.code === 'permission-denied' ? t('socialPermission') : String(e?.message ?? e);
}

export function SocialView() {
  const { settings, setSettings } = useApp();
  const t = useT();
  const sync = useSync();
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ error?: boolean; text: string } | null>(null);
  // the latest public cards of the people on the list (names may have changed, sharing may be off)
  const [cards, setCards] = useState<Record<string, ProfileCard | null>>({});
  const [failed, setFailed] = useState<Record<string, string>>({});
  // friend feed: each person's latest milestones (from their shared progress)
  const [feeds, setFeeds] = useState<Record<string, FeedEvent[]>>({});
  const friends = settings.friends;
  const friendKey = friends.map((f) => f.code).join();
  // your own milestones: this device's, plus what your shared profile has from your other devices
  const [selfLocal, setSelfLocal] = useState(() => loadSelfFeed().ev);
  const [selfShared, setSelfShared] = useState<FeedEvent[]>([]);
  useEffect(() => onSelfFeed(() => setSelfLocal(loadSelfFeed().ev)), []);
  useEffect(() => {
    if (!settings.profileCode || !settings.shareProgress) return setSelfShared([]);
    let alive = true;
    loadProfile(settings.profileCode)
      .then((p) => alive && setSelfShared(p?.progress?.ev ?? []))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [settings.profileCode, settings.shareProgress]);
  const selfEvents = useMemo(() => mergeFeeds(selfLocal, selfShared), [selfLocal, selfShared]);

  useEffect(() => {
    let alive = true;
    for (const f of friends)
      loadProfile(f.code)
        .then((p) => {
          if (!alive) return;
          setCards((c) => ({ ...c, [f.code]: p?.card ?? null }));
          setFeeds((x) => ({ ...x, [f.code]: p?.progress?.ev ?? [] }));
        })
        .catch((e) => alive && setFailed((x) => ({ ...x, [f.code]: errorText(e, t) })));
    return () => {
      alive = false;
    };
  }, [friendKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // keep the saved names in step with what people call themselves now
  useEffect(() => {
    const renamed = friends.map((f) => {
      const c = cards[f.code];
      return c && c.name && c.name !== f.name ? { ...f, name: c.name } : f;
    });
    if (renamed.some((f, i) => f !== friends[i])) setSettings({ ...settings, friends: renamed });
  }, [cards]); // eslint-disable-line react-hooks/exhaustive-deps

  const add = async () => {
    const code = parseCode(input);
    if (!code) return setMsg({ error: true, text: t('socialBadCode') });
    if (code === settings.profileCode) return setMsg({ error: true, text: t('socialOwnCode') });
    if (friends.some((f) => f.code === code)) return setMsg({ error: true, text: t('socialAlready') });
    setBusy(true);
    setMsg(null);
    try {
      const p = await loadProfile(code, true);
      if (!p) return setMsg({ error: true, text: t('socialNotFound') });
      play('select');
      setSettings({ ...settings, friends: [...friends, { code, name: cleanName(p.card.name) }] });
      setCards((c) => ({ ...c, [code]: p.card }));
      setInput('');
      setMsg({ text: t('socialAdded', { name: p.card.name || formatCode(code) }) });
    } catch (e) {
      setMsg({ error: true, text: errorText(e, t) });
    } finally {
      setBusy(false);
    }
  };
  const remove = (code: string) => {
    play('tap');
    setSettings({ ...settings, friends: friends.filter((f) => f.code !== code) });
  };
  const when = (ms: number) =>
    ms ? new Date(ms).toLocaleDateString(settings.lang === 'ja' ? 'ja-JP' : 'en-GB', { year: 'numeric', month: 'short', day: 'numeric' }) : '';

  return (
    <div className="social-view enter">
      <div className="travel-bar">
        <button className="back-link travel-back" onClick={() => (play('tap'), navigate({ name: 'stats' }))}>
          ← {t('backToStats')}
        </button>
        <h2 className="social-title">
          <SocialIcon /> {t('socialTitle')}
        </h2>
      </div>

      <div className="social-main">
        <section className="panel social-me">
          <div className="panel-head">
            <h3>{t('socialYou')}</h3>
          </div>
          <div className="social-me-row">
            <ProfileBadge name={settings.profileName} code={settings.profileCode} own />
            <span className={'social-state small' + (settings.shareProfile ? ' on' : '')}>
              {!settings.shareProfile ? t('socialNotShared') : !sync.user ? t('socialNeedsSync') : t('socialShared')}
            </span>
            <button className="btn ghost small-btn" onClick={() => (play('tap'), navigate({ name: 'settings' }))}>
              {t('socialSettings')}
            </button>
          </div>
        </section>

        <section className="panel social-add">
          <div className="panel-head">
            <h3>{t('socialAdd')}</h3>
          </div>
          <form
            className="social-add-row"
            onSubmit={(e) => {
              e.preventDefault();
              void add();
            }}
          >
            <input className="input mono" value={input} placeholder="XXXX-XXXX" maxLength={12} spellCheck={false} autoCapitalize="characters" onChange={(e) => setInput(e.target.value)} aria-label={t('profileCode')} />
            <button className="btn primary" disabled={busy || !input.trim()}>
              {busy ? t('loading') : t('socialAddBtn')}
            </button>
          </form>
          {msg && <p className={'small ' + (msg.error ? 'danger-text' : 'muted')}>{msg.text}</p>}
          <p className="small muted">{t('socialAddNote')}</p>
        </section>

        <FriendFeed self={selfEvents} feeds={feeds} names={Object.fromEntries(friends.map((f) => [f.code, cards[f.code]?.name || f.name || formatCode(f.code)]))} />

        <section className="panel social-list">
          <div className="panel-head">
            <h3>{t('socialList')}</h3>
          </div>
          {friends.length === 0 ? (
            <p className="muted small">{t('socialEmpty')}</p>
          ) : (
            <ul>
              {friends.map((f) => {
                const c = cards[f.code];
                const gone = c === null;
                return (
                  <li key={f.code} className={gone ? 'gone' : ''}>
                    <button className="social-person" onClick={() => (play('select'), navigate({ name: 'friend', code: f.code, part: 'progress' }))}>
                      <ProfileIcon />
                      <span className="sp-name">{c?.name || f.name || formatCode(f.code)}</span>
                      <code className="sp-code">{formatCode(f.code)}</code>
                      <span className="sp-parts small muted">
                        {failed[f.code] && c === undefined
                          ? failed[f.code]
                          : gone
                          ? t('socialGone')
                          : c
                            ? [c.progress && t('socialPartProgress'), c.travel && t('socialPartTravel')].filter(Boolean).join(' · ') + (c.updatedAt ? ` · ${t('socialUpdated', { d: when(c.updatedAt) })}` : '')
                            : t('loading')}
                      </span>
                    </button>
                    <button className="mini" title={t('socialRemove')} aria-label={t('socialRemove')} onClick={() => remove(f.code)}>
                      ×
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}

/** Friend feed: what the people on the list have reached lately, newest first. */
const SELF = '';
function FriendFeed({ self, feeds, names }: { self: FeedEvent[]; feeds: Record<string, FeedEvent[]>; names: Record<string, string> }) {
  const { db, settings } = useApp();
  const t = useT();
  const ja = settings.lang === 'ja';
  const items = useMemo(
    () =>
      Object.entries(feeds)
        .filter(([code]) => code in names)
        .flatMap(([code, ev]) => ev.map((e) => ({ code, e })))
        .concat(self.map((e) => ({ code: SELF, e })))
        .sort((a, b) => b.e.t - a.e.t)
        .slice(0, 40),
    [self, feeds, names]
  );
  const ago = useMemo(() => {
    const rtf = new Intl.RelativeTimeFormat(ja ? 'ja' : 'en', { numeric: 'auto' });
    return (ms: number) => {
      const min = Math.round((ms - Date.now()) / 60_000);
      if (min > -60) return rtf.format(Math.min(0, min), 'minute');
      const h = Math.round(min / 60);
      if (h > -24) return rtf.format(h, 'hour');
      const d = Math.round(h / 24);
      return d > -30 ? rtf.format(d, 'day') : new Date(ms).toLocaleDateString(ja ? 'ja-JP' : 'en-GB', { month: 'short', day: 'numeric' });
    };
  }, [ja]);
  const pref = (c?: string) => {
    const p = c ? db.pref(c) : null;
    return p ? (ja ? p.name : p.en) : '';
  };
  return (
    <section className="panel social-feed">
      <div className="panel-head">
        <h3>{t('feedTitle')}</h3>
      </div>
      {items.length === 0 ? (
        <p className="muted small">{t('feedEmpty')}</p>
      ) : (
        <ul>
          {items.map(({ code, e }, i) => {
            const tier = e.k === 'tier' ? TIERS[(e.v ?? 1) - 1] : undefined;
            const me = code === SELF;
            const vars = { name: names[code], pref: pref(e.p), tier: tier ? t(`tier_${tier}` as any) : '', pct: e.v ?? 0 };
            const text =
              e.k === 'study' ? t(me ? 'feedStudySelf' : 'feedStudy', vars) : e.k === 'tier' ? t(me ? 'feedTierSelf' : 'feedTier', vars) : t(me ? 'feedPctSelf' : 'feedPct', vars);
            return (
              <li key={code + e.t + e.k + (e.p ?? '') + i} className={`feed-ev ev-${e.k} ${me ? 'me' : ''}`}>
                <button className="feed-item" onClick={() => (play('select'), navigate(me ? { name: 'stats' } : { name: 'friend', code, part: 'progress' }))}>
                  <span className="feed-icon" aria-hidden>
                    {tier ? (
                      <TierMedal tier={tier} size={18} />
                    ) : e.k === 'study' ? (
                      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M4 5.5A1.5 1.5 0 0 1 5.5 4H11v16H5.5A1.5 1.5 0 0 1 4 18.5Z" />
                        <path d="M20 5.5A1.5 1.5 0 0 0 18.5 4H13v16h5.5a1.5 1.5 0 0 0 1.5-1.5Z" />
                      </svg>
                    ) : (
                      <span className="feed-pct">{e.v}%</span>
                    )}
                  </span>
                  <span className="feed-text">{text}</span>
                  <span className="feed-when small muted">{ago(e.t)}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/** Someone's shared profile: their progress screen or travel log, read-only. */
export function FriendView({ code, part }: { code: string; part: 'progress' | 'travel' }) {
  const { settings, setSettings } = useApp();
  const t = useT();
  const [loaded, setLoaded] = useState<Loaded>({ state: 'loading' });
  useEffect(() => {
    let alive = true;
    loadProfile(code)
      .then((p) => alive && setLoaded(p ? { state: 'ok', profile: p } : { state: 'missing' }))
      .catch((e) => alive && setLoaded({ state: 'error', message: errorText(e, t) }));
    return () => {
      alive = false;
    };
  }, [code]); // eslint-disable-line react-hooks/exhaustive-deps

  const profile = loaded.state === 'ok' ? loaded.profile : null;
  const progress = useMemo(() => (profile?.progress ? new SharedProgress(profile.progress) : null), [profile]);
  const travel = useMemo(() => (profile?.travel ? new SharedTravel(profile.travel) : null), [profile]);
  const known = settings.friends.some((f) => f.code === code);

  const header = (
    <>
      <button className="back-link travel-back" onClick={() => (play('tap'), navigate({ name: 'social' }))}>
        ← {t('socialBack')}
      </button>
      {profile && <ProfileBadge name={profile.card.name} code={code} />}
      <div className="seg friend-parts" role="tablist">
        <button role="tab" aria-selected={part === 'progress'} className={part === 'progress' ? 'on' : ''} disabled={!progress} onClick={() => navigate({ name: 'friend', code, part: 'progress' })}>
          {t('socialPartProgress')}
        </button>
        <button role="tab" aria-selected={part === 'travel'} className={part === 'travel' ? 'on' : ''} disabled={!travel} onClick={() => navigate({ name: 'friend', code, part: 'travel' })}>
          <TravelIcon /> {t('socialPartTravel')}
        </button>
      </div>
      {profile && !known && (
        <button className="btn ghost small-btn" onClick={() => (play('select'), setSettings({ ...settings, friends: [...settings.friends, { code, name: cleanName(profile.card.name) }] }))}>
          + {t('socialAddBtn')}
        </button>
      )}
      <span className="friend-readonly small muted">{t('socialReadOnly')}</span>
    </>
  );

  if (!profile) {
    return (
      <div className="social-view enter">
        <div className="stats-top">{header}</div>
        <p className={'social-status' + (loaded.state === 'error' || loaded.state === 'missing' ? ' danger-text' : ' muted')}>
          {loaded.state === 'loading' ? t('loading') : loaded.state === 'missing' ? t('socialGone') : loaded.state === 'error' ? loaded.message : ''}
        </p>
      </div>
    );
  }
  if (part === 'travel' && travel) return <TravelLogView key={'t' + code} shared={{ travel, header }} />;
  if (part === 'progress' && progress) return <StatsView key={'p' + code} shared={{ progress, header }} />;
  // the part asked for isn't shared (any more)
  return (
    <div className="social-view enter">
      <div className="stats-top">{header}</div>
      <p className="social-status muted">{t('socialPartOff')}</p>
    </div>
  );
}
