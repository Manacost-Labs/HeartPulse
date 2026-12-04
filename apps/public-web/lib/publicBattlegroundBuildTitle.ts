/**
 * Russian names of the open Battlegrounds builds. Firestone names its strategies in English, tribe first
 * («Mech APM», «Beast Lobster»); the page writes them the way the HSReplay compositions already read
 * («Нежить: APM-нежить»): the tribe, a colon, the build. A build name missing from the glossary keeps the
 * source's spelling after the Russian tribe, and a name already in Russian is left as it is.
 */
const TRIBES: Record<string, string> = {
  aberration: 'Аберрации', beast: 'Звери', demon: 'Демоны', dragon: 'Драконы', elemental: 'Элементали',
  mech: 'Механизмы', murloc: 'Мурлоки', naga: 'Наги', neutral: 'Без типа', pirate: 'Пираты',
  quilboar: 'Свинобразы', undead: 'Нежить',
};

// Card names follow the Russian client (`public/bg-legacy/bgs-library.json`), mechanics its keywords.
const NAMES: Record<string, string> = {
  apm: 'APM',
  attack: 'Атака',
  automaton: 'Автоматон',
  azerite: 'Живой азерит',
  beetle: 'Жуки',
  'bonus keyword': 'Ключевые слова',
  'boost shop': 'Усиление таверны',
  bounty: 'Вознаграждения',
  butcher: 'Друстский мясник',
  'choose one': 'Выберите одно',
  deathrattle: 'Предсмертный хрип',
  discard: 'Сброс',
  discover: 'Раскрытие',
  'divine shield': 'Божественный щит',
  'end of turn': 'Конец хода',
  'eternal knight': 'Вечный рыцарь',
  'felboar spam': 'Скверносвины',
  'gem spam': 'Кровавые самоцветы',
  glambot: 'Гламбот',
  goldrinn: 'Голдринн',
  "goldrinn's blessing": 'Благословение Голдринна',
  handbuff: 'Усиление в руке',
  kalecgos: 'Калесгос',
  leviathan: 'Левиафан',
  lobster: 'Вкусный омар',
  ooze: 'Слизни',
  overflow: 'Переполнение',
  scam: 'Скам',
  'self damage': 'Урон себе',
  shield: 'Божественный щит',
  'shop buff': 'Усиление таверны',
  spell: 'Заклинания',
  'spell power': 'Сила заклинаний',
  'tea set': 'Чайный сервиз',
  tempest: 'Вольная буря',
  volumizer: 'Звукорегуляторы',
};

const CYRILLIC = /[А-Яа-яЁё]/u;
const glossaryKey = (value: string) => value.toLowerCase().replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim();

/** `true` for text the page can show as Russian copy. */
export const isRussianText = (value: string) => CYRILLIC.test(value);

function split(title: string): { tribe: string; name: string } | null {
  // «Murloc_Spell»: Firestone joins some names with an underscore.
  const [head = '', ...rest] = title.trim().replace(/_+/g, ' ').split(/\s+/);
  const word = head.toLowerCase();
  const tribe = TRIBES[word] ?? TRIBES[word.replace(/s$/, '')];
  return tribe && rest.length ? { tribe, name: rest.join(' ') } : null;
}

/** The tribe a build's English name starts with, in Russian («Mech APM» → «Механизмы»), or `null`. */
export function battlegroundBuildTribe(title: string): string | null {
  return isRussianText(title) ? null : split(title)?.tribe ?? null;
}

/** «Mech APM» → «Механизмы: APM», «Beast Lobster» → «Звери: Вкусный омар»; a Russian name stays as it is. */
export function battlegroundBuildTitle(title: string): string {
  if (isRussianText(title)) return title;
  const parts = split(title);
  if (!parts) return NAMES[glossaryKey(title)] ?? title;
  return `${parts.tribe}: ${NAMES[glossaryKey(parts.name)] ?? parts.name}`;
}
