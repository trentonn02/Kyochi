import { useApp, useT } from '../app/context';
import { UNLIMITED } from '../quiz/planner';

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
 * How much to study: new places per day and questions per session (and, in Settings, the retention target).
 * Shown in Settings → Review and on the study screen before a session starts.
 */
export function ReviewLimits({ retention }: { retention?: boolean }) {
  const { settings, setSettings } = useApp();
  const t = useT();
  const lim = (n: number) => (n < 0 ? '∞ ' + t('unlimited') : String(n));
  return (
    <div className="review-limits">
      {/* far right of each slider = no limit (stored as -1) */}
      <div className="set-row">
        <span>
          {t('newPerDay')}: <b className="val">{lim(settings.newPerDay)}</b>
        </span>
        <LimitSlider value={settings.newPerDay} min={0} max={200} step={5} onChange={(v) => setSettings({ ...settings, newPerDay: v })} />
      </div>
      <div className="set-row">
        <span>
          {t('sessionSize')}: <b className="val">{lim(settings.sessionSize)}</b>
        </span>
        <LimitSlider value={settings.sessionSize} min={5} max={200} step={5} onChange={(v) => setSettings({ ...settings, sessionSize: v })} />
      </div>
      {retention && (
        <div className="set-row">
          <span>
            {t('retentionTarget')}: <b className="val">{Math.round(settings.desiredRetention * 100)}%</b>
          </span>
          <input type="range" min={0.8} max={0.97} step={0.01} value={settings.desiredRetention} onChange={(e) => setSettings({ ...settings, desiredRetention: Number(e.target.value) })} />
        </div>
      )}
    </div>
  );
}
