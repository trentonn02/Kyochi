import { useApp } from '../app/context';
import type { Prefecture, Unit } from '../data/types';
import { formatReading } from '../i18n/kana';

/** Ruby-annotated Japanese name: stem and administrative suffix are annotated separately (ふなばし|し). */
export function Ruby({ text, reading, show }: { text: string; reading: string | null; show: boolean }) {
  const { settings } = useApp();
  if (!show || !reading) return <>{text}</>;
  const r = formatReading(reading, { script: settings.furiganaScript, longVowelMark: settings.longVowelMark });
  return (
    <ruby>
      {text}
      <rp>(</rp>
      <rt>{r}</rt>
      <rp>)</rp>
    </ruby>
  );
}

/** The administrative ending is wrapped in .pn-suffix so coloured names can keep it plain (東村山|市). */
function SplitRuby({ name, stem, suffix, show }: { name: string; stem: string | null; suffix: string | null; show: boolean }) {
  if (stem == null || suffix == null) {
    if (/[都道府県市町村区]$/.test(name) && name.length > 1)
      return (
        <>
          {name.slice(0, -1)}
          <span className="pn-suffix">{name.slice(-1)}</span>
        </>
      );
    return <Ruby text={name} reading={null} show={false} />;
  }
  if (!suffix) return <Ruby text={name} reading={stem} show={show} />;
  return (
    <>
      <Ruby text={name.slice(0, -1)} reading={stem} show={show} />
      <span className="pn-suffix">
        <Ruby text={name.slice(-1)} reading={suffix} show={show} />
      </span>
    </>
  );
}

interface Props {
  unit: Unit;
  /** prepend the parent designated city for wards (札幌市中央区) */
  full?: boolean;
  furigana?: boolean;
  className?: string;
}

/** Japanese place name with optional furigana, honouring settings. */
export function PlaceName({ unit, full = true, furigana, className }: Props) {
  const { db, settings } = useApp();
  const show = furigana ?? settings.furigana;
  const parent = full && unit.parent ? db.unit(unit.parent) : null;
  return (
    <span className={'place-name ' + (className ?? '')} lang="ja">
      {parent && <SplitRuby name={parent.name} stem={parent.stemKana} suffix={parent.suffixKana} show={show} />}
      <SplitRuby name={unit.name} stem={unit.stemKana} suffix={unit.suffixKana} show={show} />
    </span>
  );
}

export function PrefName({ pref, furigana, className }: { pref: Prefecture; furigana?: boolean; className?: string }) {
  const { settings } = useApp();
  const show = furigana ?? settings.furigana;
  return (
    <span className={'place-name ' + (className ?? '')} lang="ja">
      <SplitRuby name={pref.name} stem={pref.stemKana} suffix={pref.suffixKana} show={show} />
    </span>
  );
}

/** English name, e.g. "Funabashi City", "Chuo Ward, Sapporo". */
export function englishName(unit: Unit, parent?: Unit | null): string {
  const base = unit.en ?? unit.romaji ?? unit.name;
  switch (unit.kind) {
    case 'city':
    case 'designated-city':
      return `${base} City`;
    case 'town':
      return `${base} Town`;
    case 'village':
      return `${base} Village`;
    case 'special-ward':
      return `${base} Ward`;
    case 'city-ward':
      return `${base} Ward, ${parent?.en ?? ''}`.replace(/, $/, '');
    default:
      return 'Unassigned area';
  }
}

export function EnName({ unit, className }: { unit: Unit; className?: string }) {
  const { db } = useApp();
  return <span className={'en-name ' + (className ?? '')} lang="en">{englishName(unit, unit.parent ? db.unit(unit.parent) : null)}</span>;
}
