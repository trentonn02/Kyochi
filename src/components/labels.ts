import type { Unit } from '../data/types';
import type { StringKey } from '../i18n/strings';

type T = (k: StringKey, v?: Record<string, string | number>) => string;

export function kindLabel(u: Unit, t: T): string {
  switch (u.kind) {
    case 'city':
      return t('kind_city');
    case 'designated-city':
      return t('kind_designated');
    case 'town':
      return t('kind_town');
    case 'village':
      return t('kind_village');
    case 'special-ward':
      return t('kind_specialWard');
    case 'city-ward':
      return t('kind_cityWard');
    default:
      return t('kind_unassigned');
  }
}

/** The counter word used in 「この場所は何市でしょう？」 */
export function suffixWord(u: Unit): string {
  return u.name.slice(-1);
}
