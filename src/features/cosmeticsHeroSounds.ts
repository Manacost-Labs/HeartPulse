/**
 * The voice lines of a hero skin as the page shows them. Express passes the Hearthstone Wiki rows through:
 * English kinds («Emote: Greetings [Lunar New Year]», «Error: Need a weapon», «Unused: Sorry») and quotes in
 * wiki markup («<_I need a weapon._>», «<VO sound>»). Here a kind becomes a Russian label, a quote loses its
 * markup (a placeholder becomes no quote at all), and the rows are grouped; unused lines go last.
 */
export type CosmeticSound = { url: string; type: string; transcript: string | null };

export type CosmeticSoundRow = {
  key: string;
  url: string;
  label: string;
  /** An English proper name the label refers to (the card of a «Trigger» line); shown with `lang="en"`. */
  card: string | null;
  quote: string | null;
};

export type CosmeticSoundGroupId = 'emotes' | 'match' | 'occasions' | 'cards' | 'errors' | 'unused';
export type CosmeticSoundGroup = { id: CosmeticSoundGroupId; title: string; rows: CosmeticSoundRow[] };

const GROUP_TITLES: Record<CosmeticSoundGroupId, string> = {
  emotes: 'Эмоции',
  match: 'Реплики в матче',
  occasions: 'Праздники и особые матчи',
  cards: 'Реакции на карты',
  errors: 'Ошибки',
  unused: 'Не используются в игре',
};
const GROUP_ORDER = Object.keys(GROUP_TITLES) as CosmeticSoundGroupId[];

const EMOTES: Record<string, string> = {
  greetings: 'Приветствие', 'well played': 'Хорошо сыграно', thanks: 'Благодарность', oops: 'Ой',
  threaten: 'Угроза', wow: 'Ух ты', sorry: 'Извинение',
};

const LINES: Record<string, string> = {
  start: 'Начало матча', concede: 'Сдаться', 'running out of time': 'Время на исходе', thinking: 'Раздумья',
  'almost out of cards': 'Мало карт', 'out of cards': 'Карты закончились', 'selection in choose your hero': 'Выбор героя',
  attack: 'Атака', 'attack underlay': 'Атака', death: 'Гибель', 'death underlay': 'Гибель', victory: 'Победа',
  defeat: 'Поражение', 'hero power': 'Сила героя',
};

const ERRORS: Record<string, string> = {
  'need a weapon': 'нужно оружие', 'not enough mana': 'не хватает маны', 'minion exhausted': 'существо уже атаковало',
  'hero already attacked': 'герой уже атаковал', 'minion not ready': 'существо ещё не готово',
  'hand already full': 'рука заполнена', 'too many minions': 'на столе нет места',
  "can't target stealthed minion": 'цель в «Маскировке»', "can't play that card": 'карту нельзя разыграть',
  'not a valid target': 'неверная цель', 'must attack taunt minion': 'мешает «Провокация»', generic: 'общая',
};

const OCCASIONS: Record<string, string> = {
  mirror: 'зеркальный матч', 'lunar new year': 'Лунный фестиваль', holidays: 'Зимний Покров',
  'winter veil': 'Зимний Покров', 'happy new year': 'Новый год', 'fire festival': 'Огненный солнцеворот',
  'pirate day': 'День пирата', 'happy halloween': 'Тыквовин', halloween: 'Тыквовин',
  'happy noblegarden': 'Сад чудес', noblegarden: 'Сад чудес', brewfest: 'Хмельной фестиваль',
};

// Opponents of hero-specific match starts («Start [Rexxar]»).
const HEROES: Record<string, string> = {
  'anduin wrynn': 'Андуин Ринн', 'garrosh hellscream': 'Гаррош Адский Крик', "gul'dan": 'Гул’дан',
  'illidan stormrage': 'Иллидан Ярость Бури', 'jaina proudmoore': 'Джайна Праудмур',
  'malfurion stormrage': 'Малфурион Ярость Бури', rexxar: 'Рексар', thrall: 'Тралл',
  'uther lightbringer': 'Утер Светоносный', 'valeera sanguinar': 'Валира Сангвинар', 'the lich king': 'Король-лич',
};

const key = (value: string) => value.toLowerCase().replace(/\s+/g, ' ').trim();

function occasionLabel(value: string): string {
  const known = OCCASIONS[key(value)];
  return known ?? `соперник: ${HEROES[key(value)] ?? value}`;
}

/** «<_I need a weapon._>» → «I need a weapon.»; a placeholder («<VO sound>», «<underlay sound>») → null. */
export function cosmeticSoundQuote(transcript: string | null): string | null {
  const text = String(transcript ?? '').replace(/\s+/g, ' ').trim()
    .replace(/^<+/, '').replace(/>+$/, '').replace(/^_+/, '').replace(/_+$/, '').trim();
  return !text || /^(?:vo|underlay)\s+sound$/i.test(text) ? null : text;
}

/** The Russian label, the group and the card name of one wiki kind. */
export function cosmeticSoundKind(type: string): { group: CosmeticSoundGroupId; label: string; card: string | null } {
  let rest = type.replace(/\s+/g, ' ').trim();
  const unused = /^unused:\s*/i.test(rest);
  rest = rest.replace(/^unused:\s*/i, '');
  const bracket = /^(.*?)\s*\[([^\]]+)\]$/.exec(rest);
  if (bracket) rest = bracket[1];
  const occasion = bracket ? ` (${occasionLabel(bracket[2])})` : '';
  const prefixed = /^(emote|error|trigger):\s*(.+)$/i.exec(rest);
  const kind = prefixed?.[1].toLowerCase();
  const name = prefixed?.[2] ?? rest;
  let group: CosmeticSoundGroupId = 'match';
  let label: string;
  let card: string | null = null;
  if (kind === 'trigger') {
    group = 'cards';
    label = 'Реакция на карту';
    card = name;
  } else if (kind === 'error') {
    group = 'errors';
    label = `Ошибка: ${ERRORS[key(name)] ?? name}`;
  } else if (kind === 'emote') {
    group = 'emotes';
    label = EMOTES[key(name)] ?? `Эмоция: ${name}`;
  } else {
    label = LINES[key(name)] ?? EMOTES[key(name)] ?? name;
  }
  if (bracket && group !== 'cards') group = 'occasions';
  return { group: unused ? 'unused' : group, label: `${label}${occasion}`, card };
}

/** The rows grouped in page order; an empty group is left out. */
export function cosmeticSoundGroups(sounds: readonly CosmeticSound[]): CosmeticSoundGroup[] {
  const rows = new Map<CosmeticSoundGroupId, CosmeticSoundRow[]>();
  sounds.forEach((sound, index) => {
    if (!sound.url) return;
    const { group, label, card } = cosmeticSoundKind(String(sound.type || ''));
    const list = rows.get(group) ?? [];
    list.push({ key: `${index}-${sound.url}`, url: sound.url, label, card, quote: cosmeticSoundQuote(sound.transcript) });
    rows.set(group, list);
  });
  return GROUP_ORDER.flatMap(id => {
    const list = rows.get(id);
    return list ? [{ id, title: GROUP_TITLES[id], rows: list }] : [];
  });
}
