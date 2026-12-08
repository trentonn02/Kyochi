import { useApp, useT } from '../app/context';
import type { Unit } from '../data/types';
import { PlaceName, EnName } from './PlaceName';
import { kindLabel } from './labels';
import { renderFact } from '../facts/facts';
import { PlaceNotes } from './PlaceNotes';
import { LEVEL_COLORS } from '../srs/mastery';
import { CardStats } from './CardStats';
import type { ProgressStore } from '../srs/progress';

/** Information panel for a selected unit (prefecture map, statistics map). */
export function UnitInfo({
  unit,
  onClose,
  onSelect,
  compact,
  source,
}: {
  unit: Unit;
  onClose?: () => void;
  onSelect?: (code: string) => void;
  compact?: boolean;
  /** someone else's progress (Social): shown instead of one's own, and no notes */
  source?: Pick<ProgressStore, 'get' | 'level'>;
}) {
  const app = useApp();
  const { db, settings, facts } = app;
  const progress = source ?? app.progress;
  const t = useT();
  const pref = db.pref(unit.pref)!;
  const region = db.regionOfPref(unit.pref);
  const parent = unit.parent ? db.unit(unit.parent) : null;
  const lang = settings.lang;
  const nm = (c: string) => {
    const u = db.unit(c);
    return u ? (lang === 'en' ? u.en ?? u.name : u.name) : c;
  };
  const level = progress.level(unit.code);
  // the panel already shows area, 郡, neighbors and wards, so only list the distinctive facts here
  const list = facts.of(unit.code).filter((f) => f.priority > 0);

  return (
    <div className="unit-info">
      <div className="ui-head">
        <div>
          <div className="label-small">{kindLabel(unit, t)}</div>
          <h2 className="ui-name">
            <PlaceName unit={unit} />
          </h2>
          {unit.kind !== 'unassigned' && (
            <div className="ui-en">
              <EnName unit={unit} />
            </div>
          )}
        </div>
        {onClose && (
          <button className="close" onClick={onClose} aria-label="close">
            ×
          </button>
        )}
      </div>
      {unit.northern && <div className="note">{t('northernNote')}</div>}
      {unit.kind === 'unassigned' && <div className="note">{t('unassignedNote')}</div>}
      <dl className="ui-facts">
        <dt>{t('prefecture')}</dt>
        <dd>
          {lang === 'ja' ? pref.name : pref.en} <span className="muted">· {lang === 'ja' ? region.name : region.en}</span>
        </dd>
        {parent && (
          <>
            <dt>{t('wardOf')}</dt>
            <dd>
              <button className="linkish" onClick={() => onSelect?.(parent.code)}>
                {nm(parent.code)}
              </button>{' '}
              <span className="muted">({t('kind_designated')})</span>
            </dd>
          </>
        )}
        {unit.children && (
          <>
            <dt>{t('kind_cityWard')}</dt>
            <dd className="chips">
              {unit.children.map((c) => (
                <button key={c} className="chip" onClick={() => onSelect?.(c)}>
                  {nm(c)}
                </button>
              ))}
            </dd>
          </>
        )}
        {unit.gun && (
          <>
            <dt>{t('gun')}</dt>
            <dd>{unit.gun}</dd>
          </>
        )}
        {unit.subpref && (
          <>
            <dt>{t('subpref')}</dt>
            <dd>{unit.subpref}</dd>
          </>
        )}
        <dt>{t('area')}</dt>
        <dd>{t('areaApprox', { v: unit.areaKm2.toLocaleString() })}</dd>
        {unit.parts > 1 && !unit.aggregate && (
          <>
            <dt>{t('parts')}</dt>
            <dd>{t('partsN', { n: unit.parts.toLocaleString() })}</dd>
          </>
        )}
        {!compact && unit.neighbors?.length > 0 && (
          <>
            <dt>{t('neighbors')}</dt>
            <dd className="chips">
              {unit.neighbors.map((c) => (
                <button key={c} className="chip" onClick={() => onSelect?.(c)} title={db.unit(c)?.pref !== unit.pref ? db.pref(db.unit(c)!.pref)?.name : undefined}>
                  {nm(c)}
                  {db.unit(c)?.pref !== unit.pref && <span className="muted"> ({lang === 'ja' ? db.pref(db.unit(c)!.pref)!.name : db.pref(db.unit(c)!.pref)!.en})</span>}
                </button>
              ))}
            </dd>
          </>
        )}
        <dt>{t('code')}</dt>
        <dd className="mono">{unit.code6 ?? unit.code}</dd>
      </dl>
      {unit.kind !== 'unassigned' && (
        <div className="ui-progress">
          <div className="label-small">{t('progress')}</div>
          <div className="level-line">
            <span className="swatch" style={{ background: LEVEL_COLORS[level] }} />
            {t(`level${level}` as any)}
          </div>
          <CardStats unit={unit.code} source={source} />
        </div>
      )}
      {!compact && list.length > 0 && (
        <div className="ui-factlist">
          <div className="label-small">{t('funFact')}</div>
          <ul>
            {list.slice(0, 8).map((f) => (
              <li key={f.id}>
                {renderFact(f, lang)}{' '}
                {f.source.url ? (
                  <a className="src" href={f.source.url} target="_blank" rel="noreferrer">
                    {f.source.name}
                  </a>
                ) : (
                  <span className="src">{f.source.name}</span>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
      {!compact && !source && unit.kind !== 'unassigned' && <PlaceNotes code={unit.code} />}
    </div>
  );
}
