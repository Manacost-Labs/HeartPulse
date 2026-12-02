import { constructedFacetValues } from '../modules/constructedCards/public';
import { CONSTRUCTED_SET_LABELS, constructedSetLabel } from './constructedCardLabels';
import { constructedCardMetricCaption } from './constructedCardMetrics';

export type ConstructedCardFilterOption = {
  value: string;
  label: string;
  icon?: string;
  iconAlt?: string;
  disabled?: boolean;
  /** A paid choice for this viewer: marked with a lock (and «по подписке» for a screen reader); still selectable. */
  locked?: boolean;
};

const STATISTIC_SORT_DEFINITIONS = [
  { value: 'popularity', label: constructedCardMetricCaption('deckPopularity') },
  { value: 'winrate', label: constructedCardMetricCaption('deckWinrate') },
  { value: 'games', label: constructedCardMetricCaption('timesPlayed') },
] as const;

export const CONSTRUCTED_CLASS_LABELS: Record<string, string> = {
  DEATHKNIGHT: 'Рыцарь смерти',
  DEMONHUNTER: 'Охотник на демонов',
  DRUID: 'Друид',
  HUNTER: 'Охотник',
  MAGE: 'Маг',
  PALADIN: 'Паладин',
  PRIEST: 'Жрец',
  ROGUE: 'Разбойник',
  SHAMAN: 'Шаман',
  WARLOCK: 'Чернокнижник',
  WARRIOR: 'Воин',
  NEUTRAL: 'Нейтральные',
  DREAM: 'Сон',
};

export const CONSTRUCTED_RARITY_LABELS: Record<string, string> = {
  FREE: 'Базовая',
  COMMON: 'Обычная',
  RARE: 'Редкая',
  EPIC: 'Эпическая',
  LEGENDARY: 'Легендарная',
};

export const CONSTRUCTED_TYPE_LABELS: Record<string, string> = {
  MINION: 'Существо',
  SPELL: 'Заклинание',
  WEAPON: 'Оружие',
  LOCATION: 'Локация',
  HERO: 'Герой',
  ENCHANTMENT: 'Эффект',
};

const SETS_WITH_LOCAL_LOGOS = new Set(Object.keys(CONSTRUCTED_SET_LABELS).filter(value => value !== 'BE'));
const RARITY_ICONS: Record<string, string> = {
  FREE: '/assets/common.png',
  COMMON: '/assets/common.png',
  RARE: '/assets/rare.png',
  EPIC: '/assets/epic.png',
  LEGENDARY: '/assets/legendary.png',
};

function translatedCode(value: string, labels: Record<string, string>): string {
  return labels[value.trim().toUpperCase()] || value
    .toLocaleLowerCase('ru-RU')
    .replace(/_/g, ' ')
    .replace(/(^|\s)\S/g, letter => letter.toLocaleUpperCase('ru-RU'));
}

export function constructedClassLabel(value: string): string {
  return translatedCode(value, CONSTRUCTED_CLASS_LABELS);
}

/** HearthstoneJSON CardClass ids: the card catalog sends `multi_class` as these numbers. */
const CARD_CLASS_BY_ID: Readonly<Record<number, string>> = {
  1: 'DEATHKNIGHT', 2: 'DRUID', 3: 'HUNTER', 4: 'MAGE', 5: 'PALADIN', 6: 'PRIEST', 7: 'ROGUE', 8: 'SHAMAN', 9: 'WARLOCK',
  10: 'WARRIOR', 14: 'DEMONHUNTER',
};

/** The classes of a multi-class card (`ROGUE`, `WARRIOR`); empty for a card of one class. */
function multiClassKeys(value: ReadonlyArray<string | number> | null | undefined): string[] {
  const keys = (value ?? [])
    .map(item => (typeof item === 'number' ? CARD_CLASS_BY_ID[item] : String(item).trim().toUpperCase()))
    .filter((item): item is string => Boolean(item) && item !== 'NEUTRAL');
  return keys.length > 1 ? keys : [];
}

/**
 * The class row of a card page. A multi-class card is `NEUTRAL` in `class` and lists its classes in
 * `multi_class`; it reads «Классы: Разбойник, Воин», not «Нейтральные».
 */
export function constructedCardClassLabel(card: { class?: string | null; multi_class?: ReadonlyArray<string | number> | null }): { label: string; value: string } {
  const classes = multiClassKeys(card.multi_class);
  return classes.length
    ? { label: 'Классы', value: classes.map(constructedClassLabel).join(', ') }
    : { label: 'Класс', value: constructedClassLabel(card.class || 'NEUTRAL') };
}

export function constructedRarityLabel(value: string): string {
  return translatedCode(value, CONSTRUCTED_RARITY_LABELS);
}

export function constructedTypeLabel(value: string): string {
  return translatedCode(value, CONSTRUCTED_TYPE_LABELS);
}

export function constructedClassIcon(value?: string | null): string {
  const key = String(value || 'neutral').toLocaleLowerCase('ru-RU').replace(/_/g, '');
  return key === 'neutral' ? '/class_icon/neutral.webp' : `/class_icon/ui/${key}-64.webp`;
}

export function classFilterOptions(values: string[]): ConstructedCardFilterOption[] {
  return [
    { value: '', label: 'Все классы', icon: '/class_icon/ui/all-96.webp', iconAlt: '' },
    ...constructedFacetValues(values).map(value => ({
      value,
      label: constructedClassLabel(value),
      icon: constructedClassIcon(value),
      iconAlt: '',
    })),
  ];
}

export function setFilterOptions(values: string[]): ConstructedCardFilterOption[] {
  return [
    { value: '', label: 'Все дополнения' },
    ...constructedFacetValues(values).map(value => ({
      value,
      label: constructedSetLabel(value),
      icon: SETS_WITH_LOCAL_LOGOS.has(value)
        ? `/constructed-filter-icons/sets/${value.toLocaleLowerCase('en-US')}.webp`
        : undefined,
      iconAlt: '',
    })),
  ];
}

export function numericFilterOptions(
  anyLabel: string,
  icon: string,
): ConstructedCardFilterOption[] {
  return [
    { value: '', label: anyLabel, icon, iconAlt: '' },
    ...Array.from({ length: 11 }, (_, value) => ({
      value: String(value),
      label: String(value),
      icon,
      iconAlt: '',
    })),
  ];
}

export function rarityFilterOptions(values: string[]): ConstructedCardFilterOption[] {
  return [
    { value: '', label: 'Любая' },
    ...constructedFacetValues(values).map(value => ({
      value,
      label: constructedRarityLabel(value),
      icon: RARITY_ICONS[value],
      iconAlt: '',
    })),
  ];
}

export function statisticSortOptions(hasAccess: boolean): ConstructedCardFilterOption[] {
  return STATISTIC_SORT_DEFINITIONS.map(option => ({
    value: option.value,
    label: hasAccess ? option.label : `🔒 ${option.label} · Алмаз`,
    disabled: !hasAccess,
  }));
}

export function textFilterOptions(
  anyLabel: string,
  values: string[],
  label: (value: string) => string,
): ConstructedCardFilterOption[] {
  return [
    { value: '', label: anyLabel },
    ...constructedFacetValues(values).map(value => ({ value, label: label(value) })),
  ];
}
