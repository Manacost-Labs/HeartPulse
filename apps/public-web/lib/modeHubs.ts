/**
 * The two mode hubs (`/standard/`, `/wild/`); Arena and Battlegrounds moved to hs-manacost.ru:
 * the one-line lead and the links each hub prints in its server HTML
 * (docs/specs/seo-query-clusters.md, «Mode hubs»). Server-only content: it is
 * imported by server components and never reaches the browser bundle.
 *
 * A link goes only to an indexable page of the route inventory, at its
 * canonical address (trailing slash, no query): a noindex page or a filtered
 * URL is not a hub entry.
 */
export type ModeHubId = 'standard' | 'wild';

export type ModeHubLink = { href: string; title: string; text: string };

export type ModeHub = {
  id: ModeHubId;
  /** Registry path (`config/public-seo-pages.json`), without the trailing slash. */
  path: string;
  /** The name of the mode in the list of the other hubs. */
  name: string;
  heading: string;
  /** One line under the heading, like the subtitle of any section page; no prose for robots (owner rule, #538). */
  lead: string;
  /** Heading of the block of open data. */
  nowTitle: string;
  links: readonly ModeHubLink[];
};


export const MODE_HUBS: Readonly<Record<ModeHubId, ModeHub>> = {
  standard: {
    id: 'standard',
    path: '/standard',
    name: 'Стандарт',
    heading: 'Стандарт Hearthstone: колоды, мета и архетипы',
    lead: 'Мета, архетипы, матчапы и карты Стандарта.',
    nowTitle: 'Сейчас в Стандарте',
    links: [
      { href: '/standard/meta/', title: 'Мета Hearthstone', text: 'Тир-лист колод Стандарта: винрейт, популярность и число игр каждого архетипа.' },
      { href: '/standard/decks/', title: 'Лучшие колоды', text: 'Лучший архетип каждого класса с кодом колоды.' },
      { href: '/standard/archetypes/', title: 'Архетипы', text: 'Каталог архетипов с винрейтом и долей игр; у сильных архетипов есть своя страница.' },
      { href: '/standard/matchups/', title: 'Матчапы', text: 'Таблица шансов: как архетипы Стандарта играют друг против друга.' },
      { href: '/standard/fun-decks/', title: 'Фан-колоды', text: 'Необычные колоды вне меты с составом карт и числом игр.' },
      { href: '/standard/cards/', title: 'Карты Hearthstone', text: 'Библиотека карт с фильтрами и отдельной страницей каждой карты.' },
      { href: '/standard/cards/standard/', title: 'Карты Стандарта', text: 'Только карты, которые сейчас разрешены в Стандарте.' },
    ],
  },
  wild: {
    id: 'wild',
    path: '/wild',
    name: 'Вольный формат',
    heading: 'Вольный формат Hearthstone: колоды и карты',
    lead: 'Колоды и карты Вольного формата.',
    nowTitle: 'Сейчас в Вольном формате',
    links: [
      { href: '/standard/meta/wild/', title: 'Мета Вольного формата', text: 'Тир-лист колод Вольного: винрейт, популярность и число игр архетипов.' },
      { href: '/standard/archetypes/wild/', title: 'Архетипы', text: 'Винрейт и доля игр архетипов Вольного формата.' },
      { href: '/standard/matchups/', title: 'Матчапы', text: 'Шансы архетипов друг против друга, формат «Вольный» в переключателе.' },
      { href: '/standard/fun-decks/', title: 'Фан-колоды', text: 'Необычные колоды Стандарта и Вольного формата.' },
      { href: '/standard/cards/wild/', title: 'Карты Вольного формата', text: 'Библиотека всех карт, разрешённых в Вольном.' },
    ],
  },
};

export const MODE_HUB_ORDER: readonly ModeHubId[] = ['standard', 'wild'];
