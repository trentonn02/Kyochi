import { useState } from 'react';
import { useT } from '../app/context';
import { play } from '../sound/sound';

/**
 * Named presets the user saves (main-menu look, study-screen colours). Save the current settings under a name,
 * apply a saved one with a click, delete with ×. Saving under an existing name replaces it.
 */
export function SavedPresets<T>({
  items,
  current,
  onChange,
  onApply,
  swatches,
}: {
  items: { name: string; value: T }[];
  /** the current settings, saved when the user presses Save */
  current: () => T;
  onChange: (items: { name: string; value: T }[]) => void;
  onApply: (value: T) => void;
  /** a few colours to preview each preset */
  swatches?: (value: T) => string[];
}) {
  const t = useT();
  const [name, setName] = useState('');
  const save = () => {
    const n = name.trim() || t('presetDefaultName', { n: items.length + 1 });
    const rest = items.filter((i) => i.name !== n);
    onChange([...rest, { name: n, value: current() }]);
    setName('');
    play('select');
  };
  return (
    <div className="saved-presets">
      <div className="label-small">{t('presetsSaved')}</div>
      {items.length === 0 ? (
        <p className="muted small">{t('presetNone')}</p>
      ) : (
        <ul className="sp-list">
          {items.map((it) => (
            <li key={it.name}>
              <button
                className="sp-apply"
                title={t('presetApply')}
                onClick={() => {
                  play('tap');
                  onApply(it.value);
                }}
              >
                {swatches && (
                  <span className="sp-swatches" aria-hidden>
                    {swatches(it.value).map((c, i) => (
                      <i key={i} style={{ background: c }} />
                    ))}
                  </span>
                )}
                <span className="sp-name">{it.name}</span>
              </button>
              <button className="mini" title={t('presetDelete')} aria-label={`${t('presetDelete')}: ${it.name}`} onClick={() => onChange(items.filter((x) => x.name !== it.name))}>
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="sp-save">
        <input
          type="text"
          className="sp-input"
          placeholder={t('presetName')}
          value={name}
          maxLength={40}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && save()}
        />
        <button className="btn" onClick={save}>
          {t('presetSave')}
        </button>
      </div>
    </div>
  );
}
