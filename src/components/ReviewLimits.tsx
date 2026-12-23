import { useApp, useT } from '../app/context';
import { UNLIMITED } from '../quiz/planner';
import { reviewFor, type ReviewPrefs } from '../settings/settings';
import { play } from '../sound/sound';

/** A range slider whose last position (one step past max) means "no limit" (-1). */
export function LimitSlider({ value, min, max, step, onChange }: { value: number; min: number; max: number; step: number; onChange: (v: number) => void }) {
  const top = max + step;
  return (
    <input
      type="range"
      min={min}
      max={top}
      step={step}
      value={value < 0 ? top : Math.min(value, max)}
      onChange={(e) => {
        const v = Number(e.target.value);
        onChange(v >= top ? UNLIMITED : v);
      }}
    />
  );
}

/**
 * Review settings: new places per day and the retention target.
 * - With `pref` (study screen, prefecture chosen): edits that prefecture's own settings — the first change gives it
 *   its own copy, so other prefectures are unaffected. "Use default" removes the copy again.
 * - Without `pref` (Settings, or a region/all-Japan study scope): edits the defaults, which every prefecture
 *   without its own settings follows. Prefectures with their own settings are not changed.
 */
export function ReviewLimits({ pref }: { pref?: string | null }) {
  const { settings, setSettings, db } = useApp();
  const t = useT();
  const ja = settings.lang === 'ja';
  const eff = pref ? reviewFor(settings, pref) : { newPerDay: settings.newPerDay, desiredRetention: settings.desiredRetention, custom: false };
  const set = (patch: Partial<ReviewPrefs>) => {
    if (pref) {
      const own: ReviewPrefs = { newPerDay: eff.newPerDay, desiredRetention: eff.desiredRetention, ...patch };
      setSettings({ ...settings, prefReview: { ...settings.prefReview, [pref]: own } });
    } else setSettings({ ...settings, ...patch });
  };
  const useDefault = () => {
    if (!pref) return;
    const next = { ...settings.prefReview };
    delete next[pref];
    play('tap');
    setSettings({ ...settings, prefReview: next });
  };
  const lim = (n: number) => (n < 0 ? '∞ ' + t('unlimited') : String(n));
  const p = pref ? db.pref(pref) : null;
  return (
    <div className="review-limits">
      <div className="rl-scope small">
        {p ? (
          <>
            <span className={`rl-badge ${eff.custom ? 'own' : ''}`}>{eff.custom ? t('rlOwn', { pref: ja ? p.name : p.en }) : t('rlUsingDefault', { pref: ja ? p.name : p.en })}</span>
            {eff.custom && (
              <button className="btn ghost small-btn" onClick={useDefault}>
                {t('rlUseDefault')}
              </button>
            )}
          </>
        ) : (
          <span className="rl-badge">{t('rlDefaults')}</span>
        )}
      </div>
      {/* far right of the slider = no limit (stored as -1) */}
      <div className="set-row">
        <span>
          {t('newPerDay')}: <b className="val">{lim(eff.newPerDay)}</b>
        </span>
        <LimitSlider value={eff.newPerDay} min={0} max={200} step={1} onChange={(v) => set({ newPerDay: v })} />
      </div>
      <div className="set-row">
        <span>
          {t('retentionTarget')}: <b className="val">{Math.round(eff.desiredRetention * 100)}%</b>
        </span>
        <input type="range" min={0.8} max={0.97} step={0.01} value={eff.desiredRetention} onChange={(e) => set({ desiredRetention: Number(e.target.value) })} />
      </div>
    </div>
  );
}

/** Settings → Review: the prefectures that have their own review settings, each resettable to the defaults. */
export function PrefReviewList() {
  const { settings, setSettings, db } = useApp();
  const t = useT();
  const ja = settings.lang === 'ja';
  const codes = Object.keys(settings.prefReview).filter((c) => db.pref(c)).sort();
  const reset = (c?: string) => {
    play('tap');
    // (world mode's continents keep theirs: they aren't in this list)
    if (!c) return setSettings({ ...settings, prefReview: Object.fromEntries(Object.entries(settings.prefReview).filter(([k]) => !db.pref(k))) });
    const next = { ...settings.prefReview };
    delete next[c];
    setSettings({ ...settings, prefReview: next });
  };
  const lim = (n: number) => (n < 0 ? '∞' : String(n));
  return (
    <div className="pref-review-list">
      <div className="label-small">{t('rlOwnList')}</div>
      {codes.length === 0 ? (
        <p className="muted small">{t('rlOwnNone')}</p>
      ) : (
        <>
          <ul>
            {codes.map((c) => {
              const r = settings.prefReview[c];
              return (
                <li key={c}>
                  <span className="prl-name">{ja ? db.pref(c)!.name : db.pref(c)!.en}</span>
                  <span className="prl-val small muted">
                    {t('newPerDay')} {lim(r.newPerDay)} · {Math.round(r.desiredRetention * 100)}%
                  </span>
                  <button className="btn ghost small-btn" onClick={() => reset(c)}>
                    {t('rlUseDefault')}
                  </button>
                </li>
              );
            })}
          </ul>
          {codes.length > 1 && (
            <button className="btn ghost" onClick={() => confirm(t('rlResetAllConfirm')) && reset()}>
              {t('rlResetAll')}
            </button>
          )}
        </>
      )}
    </div>
  );
}
