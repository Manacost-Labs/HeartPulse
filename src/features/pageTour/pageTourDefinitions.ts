import type { PageTourLike, PageTourMediaKind, TourPlacement } from './pageTourModel';

export type PageTourAccess = {
  authenticated: boolean;
  admin: boolean;
  standard: boolean;
  arena: boolean;
  battlegrounds: boolean;
};

export type PageTourAudience = 'all' | 'authenticated' | 'non-admin' | 'admin' | 'standard' | 'arena' | 'battlegrounds';

export type PageTourStep = {
  id: string;
  target: string;
  title: string;
  description: string;
  mobileDescription?: string;
  audience?: PageTourAudience;
  preferredPlacement?: Exclude<TourPlacement, 'bottom-sheet'>;
  /** Shown on wider screens only: a phone sheet keeps the target visible instead. */
  media?: PageTourMediaKind;
};

export type PageTourDefinition = PageTourLike & {
  title: string;
  steps: readonly PageTourStep[];
};

export function isTourStepEligible(step: PageTourStep, access: PageTourAccess): boolean {
  switch (step.audience ?? 'all') {
    case 'authenticated': return access.authenticated;
    case 'non-admin': return access.authenticated && !access.admin;
    case 'admin': return access.admin;
    case 'standard': return access.standard || access.admin;
    case 'arena': return access.arena || access.admin;
    case 'battlegrounds': return access.battlegrounds || access.admin;
    default: return true;
  }
}

export const PAGE_TOURS: readonly PageTourDefinition[] = [
  {
    id: 'profile', version: 2, paths: ['/profile'], title: 'Как устроен ваш профиль',
    steps: [
      { id: 'summary', target: 'profile-summary', title: 'Ваш профиль', description: 'Здесь имя, основной контакт и ссылка на публичный профиль, которой можно поделиться.', preferredPlacement: 'bottom' },
      { id: 'access', target: 'profile-access-status', title: 'Доступ к разделам', description: 'Есть ли у вас подписка. Что она открывает, когда её проверяли и как подтвердить Boosty — во вкладке «Подписка».', audience: 'authenticated', preferredPlacement: 'bottom' },
      { id: 'tabs', target: 'profile-tabs', title: 'Разделы кабинета', description: 'Персональные данные, подписка, статистика ваших игр из приложения Hearthpulse и сохранённые колоды. Открытая вкладка остаётся в адресе страницы.', preferredPlacement: 'bottom' },
      { id: 'telegram', target: 'profile-telegram-access', title: 'Привязка Telegram', description: 'Привяжите Telegram, чтобы входить через него и получать доступ по VIP-каналу. Поле @username в контактах привязкой не считается.', audience: 'non-admin', preferredPlacement: 'top' },
      { id: 'contacts', target: 'profile-contacts', title: 'Контакты и рассылка', description: 'Контакты нужны, только чтобы передать приз победителю конкурса. Здесь же включается рассылка. Эти поля не подтверждают подписку.', preferredPlacement: 'top' },
      { id: 'contests', target: 'profile-contests', title: 'Ваши конкурсы', description: 'Здесь появляются ваши заявки, их статус, призы и отметка победы.', preferredPlacement: 'top' },
      { id: 'actions', target: 'profile-account-actions', title: 'Ваш публичный профиль', description: 'Откройте свою публичную страницу или поделитесь ссылкой на неё. Выход из аккаунта — в правом верхнем углу.', audience: 'admin', preferredPlacement: 'top' },
    ],
  },
  {
    id: 'standard-matchups', version: 6, paths: ['/standard/matchups'], title: 'Как читать матчапы',
    steps: [
      { id: 'rank', target: 'matchups-rank', title: 'Формат', description: 'Переключайте Стандарт и Вольный: у каждого формата своя матрица. Ранг выборки указан в заголовке таблицы ниже.', audience: 'standard' },
      { id: 'views', target: 'matchups-views', title: 'Матрица или один архетип', description: '«Полная матрица» показывает все пары сразу. «Обзор архетипа» — одна колода против каждого соперника: полоса от 50%, группы «Хорошие» (52% и выше), «Ровные» (48–52%) и «Сложные» (ниже 48%), плюс средний винрейт по классам.', audience: 'standard', preferredPlacement: 'bottom' },
      { id: 'matrix', target: 'matchups-grid', title: 'Как читать цвет', description: 'Строка — ваш архетип, столбец — соперник, последний столбец — винрейт против всей меты. Зелёный — выгодно, красный — нет; цвет насыщается к ±8 п. от 50%. Бледная клетка — редкая пара, «·» — источник не публикует винрейт. Наведите на клетку, чтобы увидеть винрейт и точность.', mobileDescription: 'Выберите архетип, которым играете: на телефоне матрица становится списком его соперников, от худших к лучшим. Бледные строки — редкие пары с неточным винрейтом.', audience: 'standard', preferredPlacement: 'top', media: 'heat' },
      { id: 'summary', target: 'matchups-summary', title: 'Сильнейшие архетипы', description: 'Лидеры по винрейту против меты, у каждого — самая удобная и самая сложная пара. Нажмите архетип, чтобы открыть его обзор.', audience: 'standard', preferredPlacement: 'top' },
    ],
  },
  {
    id: 'standard-meta', version: 4, paths: ['/standard/meta'], title: 'Как читать мету',
    steps: [
      { id: 'filters', target: 'meta-filters', title: 'Срез данных', description: 'Формат, диапазон рейтинга, период и «Минимум игр» задают выборку. Карточки, тиры, таблица и карта ниже пересчитываются под этот срез; архетипы с меньшим числом игр скрыты.', audience: 'standard', preferredPlacement: 'bottom', media: 'filters' },
      { id: 'view', target: 'meta-view-switcher', title: 'Карточки, тиры или таблица', description: 'Карточки — быстрый обзор: винрейт, популярность, длина матча и звёзды в час. Тиры группируют архетипы от S до D. Таблицу можно сортировать по любому столбцу, в ней видно изменение винрейта и тренд.', audience: 'standard', media: 'views' },
      { id: 'winrate', target: 'meta-results', title: 'Винрейт и «мало»', description: 'Винрейт — доля побед. Полоса в таблице — 95% интервал: чем меньше игр, тем она шире. «мало» — меньше 500 игр, такой винрейт ещё сдвинется. Тир считается по осторожной нижней оценке: S от 53%, A от 51%, B от 49%, C от 47%.', audience: 'standard', preferredPlacement: 'bottom', media: 'interval' },
      { id: 'chart', target: 'meta-chart', title: 'Карта меты и доли', description: 'Нажмите «Показать». Правее — популярнее, выше — больше побед, размер точки — число игр, пунктир — 50%; клик открывает архетип. Во вкладке «Доли» площадь плитки — доля игр; рядом список архетипов с фильтром по классу.', audience: 'standard', preferredPlacement: 'bottom', media: 'scatter' },
      { id: 'deck', target: 'meta-deck-action', title: 'Страница архетипа', description: 'Кнопка «Архетип» в карточке или название в таблице ведут к сборкам, муллигану, матчапам и истории архетипа.', audience: 'standard', preferredPlacement: 'left' },
    ],
  },
  {
    id: 'constructed-archetypes', version: 3, paths: ['/standard/archetypes'], title: 'Как найти актуальный архетип',
    steps: [
      { id: 'format', target: 'archetypes-format', title: 'Стандарт или Вольный', description: 'Выберите игровой формат — сводка, список и число доступных сборок сразу обновятся для нужной меты.', audience: 'standard', preferredPlacement: 'bottom' },
      { id: 'class', target: 'archetypes-class-filter', title: 'Выберите класс', description: 'Нажмите иконку героя, чтобы оставить архетипы одного класса. Значок Hearthstone возвращает полный каталог.', audience: 'standard', preferredPlacement: 'bottom' },
      { id: 'search', target: 'archetypes-search', title: 'Быстрый поиск', description: 'Введите русское или английское название архетипа, чтобы уточнить выдачу без перезагрузки страницы.', audience: 'standard' },
      { id: 'sort', target: 'archetypes-sort', title: 'Что важнее', description: 'Отсортируйте каталог по популярности, винрейту, числу игр или количеству найденных сборок.', audience: 'standard' },
      { id: 'results', target: 'archetypes-results', title: 'Откройте досье', description: 'В каждой строке видны ключевые показатели. Нажмите её, чтобы перейти к сборкам, матчапам, муллигану и истории архетипа.', audience: 'standard', preferredPlacement: 'top' },
    ],
  },
  {
    id: 'constructed-archetype-detail', version: 2, paths: ['/standard/archetypes/:format/:slug', '/standard/meta/:format/:slug'], title: 'Как читать страницу архетипа',
    steps: [
      { id: 'summary', target: 'archetype-summary', title: 'Досье и показатели', description: 'Винрейт, популярность, игры, сборки, средняя длина матча и средний ход по данным HSGuru за текущий патч. Стрелка — изменение за сутки в процентных пунктах, мини-график — последние 7 дней.', audience: 'standard', preferredPlacement: 'bottom', media: 'trend' },
      { id: 'builds', target: 'archetype-builds', title: 'Сборки', description: 'Сборки идут по числу игр за 30 дней: первая — самая проверенная. Откройте состав или скопируйте код для импорта в Hearthstone.', audience: 'standard' },
      { id: 'compare', target: 'archetype-compare', title: 'Сравнение сборок', description: 'Нажмите «Сравнить сборки» и отметьте A и Б: винрейт с 95% интервалом, число игр (надёжность выборки), средняя стоимость карты, кривая маны и карты, которыми они отличаются.', audience: 'standard', preferredPlacement: 'top' },
      { id: 'analysis', target: 'archetype-analysis', title: 'Матчапы и муллиган', description: 'Фильтры сверху выбирают срез HSGuru: период (включая «Баны»), ранг, очерёдность хода и класс соперника. Матчапы против классов — сложные сверху. Влияния карты: «Муллиган» — пришла в стартовую руку, «Добор» — взята за игру, «Не пришла» — так и не пришла, «Оставлена» — оставлена в муллигане. Влияние — винрейт таких игр минус средний винрейт колоды; меньше 100 игр — ненадёжно.', audience: 'standard', preferredPlacement: 'top', media: 'impact' },
      { id: 'ranks', target: 'archetype-ranks', title: 'Винрейт по рангам', description: 'Строки — ранги, столбцы — периоды от суток до всего дополнения. Зелёный — выше 50%, красный — ниже, полный цвет при ±10 п. Бледная клетка — мало игр, пустая — меньше 100. Наведите на клетку: игры и интервал.', audience: 'standard', preferredPlacement: 'top', media: 'heat' },
      { id: 'radar', target: 'archetype-radar', title: 'Сравнение с другим архетипом', description: 'Найдите архетип в поле «Сравнить с»: радар ставит оба на шкалы от 0 до 100 — место среди всех архетипов по винрейту, популярности, длине матча, среднему ходу и подъёму по ладдеру. Ниже — кто впереди и их очный матчап.', audience: 'standard', preferredPlacement: 'top' },
      { id: 'history', target: 'archetype-history', title: 'История с полосой', description: 'Срез сохраняется каждые 12 часов. Полоса вокруг винрейта — 95% интервал: узкая, когда игр много. Пунктир — новый период HSGuru (патч или дополнение), после него счётчики начинаются заново.', audience: 'standard', preferredPlacement: 'top', media: 'band' },
    ],
  },
  {
    id: 'standard-fun-decks', version: 3, paths: ['/standard/fun-decks'], title: 'Как пользоваться фан-колодами',
    steps: [
      { id: 'method', target: 'fun-decks-method', title: 'Как считаются оценки', description: 'Раскройте «О странице»: там объясняется разница между дистанцией от меты и индексом фана и указаны минимальные пороги попадания в подборку.', preferredPlacement: 'bottom' },
      { id: 'filters', target: 'fun-decks-filters', title: 'Формат и быстрый поиск', description: 'Переключайтесь между Стандартом и Вольным режимом или найдите колоду по названию, классу, стримеру либо ближайшему архетипу.', preferredPlacement: 'bottom' },
      { id: 'metrics', target: 'fun-decks-card-metrics', title: 'Главные показатели', description: 'В карточке видны винрейт, размер выборки, отличие от ближайшей мета-колоды и итоговый индекс фана.', preferredPlacement: 'bottom' },
      { id: 'deck', target: 'fun-decks-deck-list', title: 'Полный состав и код колоды', description: 'Показаны все карты основной колоды и сайдборда, клик по карте открывает её страницу. Вид переключается над подборкой: плитки, строки или картинка колоды, а deck code можно сразу скопировать для импорта в Hearthstone.', mobileDescription: 'Показан полный состав колоды, клик по карте открывает её страницу, а deck code копируется одной кнопкой.', preferredPlacement: 'top' },
    ],
  },
  {
    id: 'standard-vicious-gold', version: 3, paths: ['/standard/vicious-gold'], title: 'Как читать Vicious Syndicate Gold',
    steps: [
      { id: 'power', target: 'vicious-power', title: 'Power Tier List', description: 'Ожидаемый винрейт колоды против меты выбранного диапазона рангов. Колоды сгруппированы по тирам S–D, полоса показывает отклонение от 50%.', audience: 'standard', preferredPlacement: 'top' },
      { id: 'power-filters', target: 'vicious-power-filters', title: 'Ранги и класс', description: 'Выберите диапазон рангов и класс. В диапазоне рядом с винрейтом видна разница с той же колодой на всех рангах.', audience: 'standard' },
      { id: 'classes', target: 'vicious-classes', title: 'Доли меты', description: 'Полоса класса делится на его архетипы: оттенок — архетип, подпись — его доля в партиях. Нажмите на класс, чтобы оставить в списке ниже только его колоды.', audience: 'standard' },
      { id: 'decks', target: 'vicious-decks', title: 'Колоды и сборки', description: 'Архетипы заметной популярности со ссылками на их страницы. Поиск и фильтр класса помогают найти нужную колоду.', audience: 'standard' },
      { id: 'build', target: 'vicious-build-action', title: 'Код и состав колоды', description: 'Сборки догружаются отдельно. Скопируйте код колоды или откройте «Колода», чтобы увидеть состав.', audience: 'standard', preferredPlacement: 'left' },
    ],
  },
  {
    id: 'standard-cards', version: 2, paths: ['/standard/cards', '/standard/cards/:format'], title: 'Как пользоваться библиотекой карт',
    steps: [
      { id: 'format', target: 'cards-format', title: 'Стандарт или Вольный', description: 'Переключайте формат, чтобы видеть только карты, разрешённые в Стандарте, либо полную библиотеку Вольного режима.' },
      { id: 'search', target: 'cards-search', title: 'Поиск по названию', description: 'Введите русское или оригинальное название карты. Результаты обновятся вместе с выбранными фильтрами.' },
      { id: 'filters', target: 'cards-filters', title: 'Точные фильтры', description: 'Отберите карты по классу, дополнению, мане, атаке, здоровью, механике, типу и редкости. Ранг и период статистики — в дополнительных фильтрах.', mobileDescription: 'Нажмите «Ещё фильтры», чтобы открыть класс, дополнение, ману, механики, ранг и период статистики. Тур не меняет их сам.', media: 'filters' },
      { id: 'sort', target: 'cards-sort', title: 'Сортировка карт', description: 'Без подписки доступны игровые признаки и новые дополнения; статистические сортировки открываются с тарифом «Алмаз».' },
      { id: 'view', target: 'cards-view-switcher', title: 'Галерея или таблица', description: 'Галерея показывает полноценные карты, а таблица упрощает сравнение характеристик и статистики.' },
      { id: 'statistics', target: 'cards-statistics', title: 'Что значат цифры', description: '«Популярность» — в скольких колодах выборки есть карта, «Винрейт колод» — доля побед этих колод, «Партий» — объём выборки. Меньше 100 партий — винрейт не показываем. По умолчанию ранг Легенда; закрытые значения отмечены замком.', preferredPlacement: 'top' },
    ],
  },
  {
    id: 'standard-card-detail', version: 2, paths: ['/standard/cards/:format/:cardId'], title: 'Что есть на странице карты',
    steps: [
      { id: 'art', target: 'card-art', title: 'Версии изображения', description: 'Эти кнопки переключают обычную, золотую, сигнатурную или алмазную версию. Нажмите большую карту выше, чтобы открыть её полностью.' },
      { id: 'identity', target: 'card-identity', title: 'Основная информация', description: 'Под названием собраны стоимость, класс, тип, редкость, дополнение, характеристики и официальное описание карты.' },
      { id: 'statistics', target: 'card-statistics', title: 'Статистика карты', description: 'Формат, ранг и период задают срез. Что значит каждый показатель — в блоке «Что значат цифры»: популярность, винрейт колод с картой, винрейт, если карта сыграна или взята, обычный ход розыгрыша, число копий и партий в выборке. Данные доступны с тарифом «Алмаз».' },
      { id: 'dynamics', target: 'card-dynamics', title: 'Динамика карты', description: 'Раскройте блок и выберите показатель и период 30, 90 или 180 дней — доступны те, что покрыты данными. Плитки — сейчас, минимум, максимум и длина истории. «Сравнить» добавляет класс или формат, у показателя «Если сыграна» полоса — 95% интервал.', audience: 'standard', media: 'trend' },
      { id: 'patches', target: 'card-patches', title: 'История изменений', description: 'Патчи расположены от новых к старым; для доступных записей можно открыть русскую публикацию на HS-Manacost.' },
      { id: 'pools', target: 'card-pools', title: 'Пулы генерации', description: 'Если карта создаёт другие карты, здесь показан её реальный пул. Кнопка «Показать все» раскрывает оставшиеся варианты.' },
      { id: 'decks', target: 'card-decks', title: 'Колоды с этой картой', description: 'Откройте изображение DeckView, изучите состав и скопируйте код подходящей колоды для импорта в игру.', preferredPlacement: 'top' },
    ],
  },
];
