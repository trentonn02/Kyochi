import { useApp, useT } from '../app/context';
import { DEFAULT_MENU_LOOK, SHELF_RANGE, TERRAIN_DEFAULT, TERRAIN_RANGE, THICKNESS_DEFAULT, THICKNESS_RANGE, withMenuTheme, type MenuLook, type MenuPreset } from '../settings/settings';
import { isMenuTheme, MENU_THEMES, THEME_SWATCH, themeStyle } from '../three/menuThemes';
import { play } from '../sound/sound';
import { DEFAULT_BORDER_OPACITY, DEFAULT_OCEAN, DEFAULT_SHALLOW, LAKE_DEFAULT, OCEAN_HORIZON } from '../three/JapanRelief';
import { resolveTheme } from '../theme/theme';
import { SavedPresets } from './SavedPresets';

// built-in colors shown in the pickers while a color is unset (paper table / Lush Menu)
export const LAND_DEFAULT ={ paper: '#ebe6d3', lush: '#aac78d' };
const SIDE_DEFAULT = { paper: '#cdbf9f', lush: '#4a4c35' };

/**
 * Main-menu map appearance: Lush Menu (independent of the theme), terrain exaggeration, island thickness and the
 * map's colors. Used both in Settings (with saved presets) and in the quick panel on the 3D map, so changes can
 * be watched live.
 */
export function AppearanceControls({ compact }: { compact?: boolean }) {
  const { settings, setSettings } = useApp();
  const t = useT();
  const isDefault = settings.terrainExaggeration === TERRAIN_DEFAULT && settings.islandThickness === THICKNESS_DEFAULT;
  const look = settings.menuLook;
  const lush = settings.menuTheme === 'lush';
  const mode = lush ? 'lush' : 'paper';
  // night / topographic bring their own colors: the color settings below don't apply to them
  const fixed = !!themeStyle(settings.menuTheme);
  const setLook = (patch: Partial<MenuLook>) => setSettings({ ...settings, menuLook: { ...look, ...patch } });
  const unset = (k: keyof MenuLook) => {
    const next = { ...look };
    delete next[k];
    setSettings({ ...settings, menuLook: next });
  };
  const paperSky = resolveTheme(settings.theme).colors.background;
  const colorRow = (k: 'land' | 'ocean' | 'shallow' | 'side' | 'sky' | 'lake', label: string, fallback: string, lushOnly = false) => {
    const disabled = lushOnly && !lush;
    return (
      <label key={k} className={`color-row ${disabled ? 'disabled' : ''}`} title={disabled ? t('lushOnly') : undefined}>
        <input type="color" value={look[k] ?? fallback} disabled={disabled} onChange={(e) => setLook({ [k]: e.target.value })} />
        <span>
          {label}
          {lushOnly && !compact && <small className="muted"> · {t('lushOnly')}</small>}
        </span>
        {look[k] && (
          <button className="mini" title={t('resetColor')} onClick={() => unset(k)}>
            ↺
          </button>
        )}
      </label>
    );
  };
  const customColors = (['land', 'ocean', 'shallow', 'side', 'sky', 'lake'] as const).some((k) => look[k]) || look.shelfKm > 0 || look.borderOpacity != null;

  return (
    <div className={`appearance ${compact ? 'compact' : ''}`}>
      {/* one theme at a time */}
      <div className="label-small">{t('menuThemeHead')}</div>
      <div className="menu-themes" role="radiogroup" aria-label={t('menuThemeHead')}>
        {MENU_THEMES.map((m) => (
          <button
            key={m}
            role="radio"
            aria-checked={settings.menuTheme === m}
            className={`menu-theme ${settings.menuTheme === m ? 'on' : ''}`}
            onClick={() => {
              play('tap');
              setSettings(withMenuTheme(settings, m));
            }}
          >
            <span className="mt-swatch" aria-hidden>
              {THEME_SWATCH[m].map((c, i) => (
                <i key={i} style={{ background: c }} />
              ))}
            </span>
            <span className="mt-name">{t((`theme_${m}`) as any)}</span>
          </button>
        ))}
      </div>
      <div className={`set-row ${settings.menuTiers ? 'dim' : ''}`}>
        <span title={t('menuTiersHoverNote')}>{t('menuTiersHover')}</span>
        <button
          className={`toggle ${settings.menuTiersHover ? 'on' : ''}`}
          role="switch"
          aria-checked={settings.menuTiersHover}
          aria-label={t('menuTiersHover')}
          onClick={() => (play('tap'), setSettings({ ...settings, menuTiersHover: !settings.menuTiersHover }))}
        >
          <span />
        </button>
      </div>
      <div className="set-row">
        <span title={t('menuTiersNote')}>{t('menuTiers')}</span>
        <button
          className={`toggle ${settings.menuTiers ? 'on' : ''}`}
          role="switch"
          aria-checked={settings.menuTiers}
          aria-label={t('menuTiers')}
          onClick={() => (play('tap'), setSettings({ ...settings, menuTiers: !settings.menuTiers }))}
        >
          <span />
        </button>
      </div>
      <div className="set-row">
        <span title={t('menuOutlinesNote')}>{t('menuOutlines')}</span>
        <button
          className={`toggle ${settings.menuOutlines ? 'on' : ''}`}
          role="switch"
          aria-checked={settings.menuOutlines}
          aria-label={t('menuOutlines')}
          onClick={() => (play('tap'), setSettings({ ...settings, menuOutlines: !settings.menuOutlines }))}
        >
          <span />
        </button>
      </div>
      <div className="set-row">
        <span>{t('menuRivers')}</span>
        <button
          className={`toggle ${settings.menuRivers ? 'on' : ''}`}
          role="switch"
          aria-checked={settings.menuRivers}
          aria-label={t('menuRivers')}
          onClick={() => (play('tap'), setSettings({ ...settings, menuRivers: !settings.menuRivers }))}
        >
          <span />
        </button>
      </div>
      <label className={`set-row ${settings.menuRivers ? '' : 'disabled'}`}>
        <span>
          {t('menuRiverOpacity')} <b className="val">{Math.round(settings.menuRiverOpacity * 100)}%</b>
        </span>
        <input type="range" min={0.1} max={1} step={0.05} value={settings.menuRiverOpacity} disabled={!settings.menuRivers} onChange={(e) => setSettings({ ...settings, menuRiverOpacity: Number(e.target.value) })} />
      </label>
      <label className="set-row">
        <span>
          {t('terrainExaggeration')} <b className="val">×{settings.terrainExaggeration}</b>
        </span>
        <input
          type="range"
          min={TERRAIN_RANGE[0]}
          max={TERRAIN_RANGE[1]}
          step={0.5}
          value={settings.terrainExaggeration}
          onChange={(e) => setSettings({ ...settings, terrainExaggeration: Number(e.target.value) })}
        />
      </label>
      <label className="set-row">
        <span>
          {t('islandThickness')} <b className="val">{settings.islandThickness} km</b>
        </span>
        <input
          type="range"
          min={THICKNESS_RANGE[0]}
          max={THICKNESS_RANGE[1]}
          step={0.5}
          value={settings.islandThickness}
          onChange={(e) => setSettings({ ...settings, islandThickness: Number(e.target.value) })}
        />
      </label>
      {!isDefault && (
        <button className="btn ghost small-btn" onClick={() => setSettings({ ...settings, terrainExaggeration: TERRAIN_DEFAULT, islandThickness: THICKNESS_DEFAULT })}>
          {t('resetDefault')} (×{TERRAIN_DEFAULT} / {THICKNESS_DEFAULT} km)
        </button>
      )}

      {fixed ? (
        <p className="muted small menu-colors-head">{t('fixedThemeNote')}</p>
      ) : (
      <>
      <div className="label-small menu-colors-head">{t('menuColors')}</div>
      <div className="color-grid menu-colors">
        {colorRow('land', t('colLand'), LAND_DEFAULT[mode])}
        {colorRow('side', t('colSide'), SIDE_DEFAULT[mode])}
        {colorRow('sky', t('colSky'), lush ? OCEAN_HORIZON : paperSky)}
        {colorRow('lake', t('colLake'), LAKE_DEFAULT[mode])}
        {colorRow('ocean', t('colOcean'), DEFAULT_OCEAN, true)}
        {colorRow('shallow', t('colShallow'), DEFAULT_SHALLOW, true)}
      </div>
      <label className={`set-row ${lush ? '' : 'disabled'}`}>
        <span>
          {t('shelfKm')} <b className="val">{look.shelfKm ? `${look.shelfKm} km` : '—'}</b>
        </span>
        <input type="range" min={SHELF_RANGE[0]} max={SHELF_RANGE[1]} step={2} value={look.shelfKm} disabled={!lush} onChange={(e) => setLook({ shelfKm: Number(e.target.value) })} />
      </label>
      <label className="set-row">
        <span>
          {t('menuBorderOpacity')} <b className="val">{Math.round((look.borderOpacity ?? DEFAULT_BORDER_OPACITY) * 100)}%</b>
        </span>
        <input type="range" min={0} max={1} step={0.05} value={look.borderOpacity ?? DEFAULT_BORDER_OPACITY} onChange={(e) => setLook({ borderOpacity: Number(e.target.value) })} />
      </label>
      {customColors && (
        <button className="btn ghost small-btn" onClick={() => setSettings({ ...settings, menuLook: { ...DEFAULT_MENU_LOOK } })}>
          {t('resetCustom')}
        </button>
      )}
      </>
      )}

      {!compact && (
        <SavedPresets<MenuPreset>
          items={settings.savedMenuLooks.map((p) => ({ name: p.name, value: p.look }))}
          current={() => ({ lushMenu: lush, menuTheme: settings.menuTheme, terrainExaggeration: settings.terrainExaggeration, islandThickness: settings.islandThickness, menuLook: { ...look } })}
          onChange={(items) => setSettings({ ...settings, savedMenuLooks: items.map((i) => ({ name: i.name, look: i.value })) })}
          onApply={(p) => setSettings({ ...withMenuTheme(settings, isMenuTheme(p.menuTheme) ? p.menuTheme : p.lushMenu ? 'lush' : 'paper'), terrainExaggeration: p.terrainExaggeration, islandThickness: p.islandThickness, menuLook: { ...DEFAULT_MENU_LOOK, ...p.menuLook } })}
          swatches={(p) => {
            const m = p.lushMenu ? 'lush' : 'paper';
            return [p.menuLook.land ?? LAND_DEFAULT[m], p.menuLook.side ?? SIDE_DEFAULT[m], p.menuLook.sky ?? (p.lushMenu ? OCEAN_HORIZON : paperSky), ...(p.lushMenu ? [p.menuLook.ocean ?? DEFAULT_OCEAN] : [])];
          }}
        />
      )}
    </div>
  );
}
