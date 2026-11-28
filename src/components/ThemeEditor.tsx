import { useApp, useT } from '../app/context';
import { COLOR_KEYS, PRESETS, contrast, onColor, resolveTheme, type ThemeColors } from '../theme/theme';
import { play } from '../sound/sound';
import type { Settings } from '../settings/settings';
import { SavedPresets } from './SavedPresets';

/** Theme presets + per-colour customisation. Changes apply instantly and persist with the other settings. */
export function ThemeEditor() {
  const { settings, setSettings } = useApp();
  const t = useT();
  const ja = settings.lang === 'ja';
  const { colors, preset } = resolveTheme(settings.theme);
  const setTheme = (theme: Settings['theme']) => setSettings({ ...settings, theme });
  const customised = Object.keys(settings.theme.custom).length > 0;
  const textContrast = contrast(colors.text, colors.background);
  const panelContrast = contrast(colors.text, colors.surface);
  const buttonContrast = contrast(onColor(colors.primary), colors.primary);
  const low = Math.min(textContrast, panelContrast) < 4.5 || buttonContrast < 4.5;

  return (
    <div className="theme-editor">
      <div className="preset-grid">
        {PRESETS.map((p) => (
          <button
            key={p.id}
            className={`preset ${preset.id === p.id ? 'on' : ''}`}
            onClick={() => {
              play('tap');
              setTheme({ preset: p.id, custom: {} });
            }}
            style={{ background: p.colors.background, color: p.colors.text, borderColor: preset.id === p.id ? p.colors.primary : undefined }}
          >
            <span className="preset-swatches">
              {(['surface', 'primary', 'accent', 'secondary', 'sea'] as (keyof ThemeColors)[]).map((k) => (
                <i key={k} style={{ background: p.colors[k] }} />
              ))}
            </span>
            <span className="preset-name">{ja ? p.ja : p.en}</span>
          </button>
        ))}
      </div>

      <div className="color-grid">
        {COLOR_KEYS.map((k) => (
          <label key={k} className="color-row">
            <input
              type="color"
              value={colors[k]}
              onChange={(e) => setTheme({ preset: settings.theme.preset, custom: { ...settings.theme.custom, [k]: e.target.value } })}
            />
            <span>{t(`color_${k}` as any)}</span>
            {settings.theme.custom[k] && (
              <button
                className="mini"
                title={t('resetColor')}
                onClick={() => {
                  const c = { ...settings.theme.custom };
                  delete c[k];
                  setTheme({ preset: settings.theme.preset, custom: c });
                }}
              >
                ↺
              </button>
            )}
          </label>
        ))}
      </div>
      <div className={`contrast ${low ? 'warn' : ''}`}>
        {t('contrast')}: {textContrast.toFixed(1)} / {panelContrast.toFixed(1)} / {buttonContrast.toFixed(1)}
        {low ? ` — ${t('contrastLow')}` : ' ✓'}
      </div>
      <div className="row-gap">
        {customised && (
          <button className="btn" onClick={() => setTheme({ preset: settings.theme.preset, custom: {} })}>
            {t('resetCustom')}
          </button>
        )}
        <button className="btn ghost" onClick={() => setTheme({ preset: 'washi', custom: {} })}>
          {t('resetTheme')}
        </button>
      </div>
      <SavedPresets<Settings['theme']>
        items={settings.savedThemes.map((p) => ({ name: p.name, value: p.theme }))}
        current={() => ({ preset: settings.theme.preset, custom: { ...settings.theme.custom } })}
        onChange={(items) => setSettings({ ...settings, savedThemes: items.map((i) => ({ name: i.name, theme: i.value })) })}
        onApply={(th) => setTheme({ preset: th.preset, custom: { ...th.custom } })}
        swatches={(th) => {
          const c = resolveTheme(th).colors;
          return [c.background, c.surface, c.primary, c.accent, c.sea];
        }}
      />
    </div>
  );
}
