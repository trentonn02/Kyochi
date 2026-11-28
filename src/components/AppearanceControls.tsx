import { useApp, useT } from '../app/context';
import { TERRAIN_DEFAULT, TERRAIN_RANGE, THICKNESS_DEFAULT, THICKNESS_RANGE } from '../settings/settings';

/**
 * Main-menu map appearance: Lush Menu (independent of the theme), terrain exaggeration and island thickness.
 * Used both in Settings and in the quick panel on the 3D map, so changes can be watched live.
 */
export function AppearanceControls({ compact }: { compact?: boolean }) {
  const { settings, setSettings } = useApp();
  const t = useT();
  const isDefault = settings.terrainExaggeration === TERRAIN_DEFAULT && settings.islandThickness === THICKNESS_DEFAULT;
  return (
    <div className={`appearance ${compact ? 'compact' : ''}`}>
      <label className="set-row">
        <span>
          {t('lushMenu')}
          {!compact && <small className="muted block">{t('lushMenuNote')}</small>}
        </span>
        <button className={`toggle ${settings.lushMenu ? 'on' : ''}`} role="switch" aria-checked={settings.lushMenu} onClick={() => setSettings({ ...settings, lushMenu: !settings.lushMenu })}>
          <span />
        </button>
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
    </div>
  );
}
