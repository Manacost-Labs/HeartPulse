'use client';

import { PublicPageShell } from '@/src/app/shell/PublicPageShell';
import { TierBadge } from '@/src/modules/arenaTierList/public';
import { publicResourceImageUrl } from '@/src/publicResourceUrl';
import type { PlacementBand } from '@/src/features/battlegroundPlacementBands';
import { lobbyTribeIcon, lobbyTribeName, minimalNeeds } from '@/src/features/battlegroundLobby';
import type { PublicBuildCard, PublicBuildRow } from '@/apps/public-web/lib/publicBattlegroundBuildsData';
import { BattlegroundBuildRow } from './BattlegroundBuildRow';
import { usePublicAccess } from './usePublicAccess';
import { navigate } from './navigation';
// The Battlegrounds parchment instead of the shell's blue dashboard veil, as on the other pages of the mode.
import '@/src/battlegrounds-shell.css';
import '@/src/features/BattlegroundHeroRows.css';
import './BattlegroundBuildPage.css';

/** A related build with its band among the whole list. */
export type RelatedBuild = { build: PublicBuildRow; band: PlacementBand | null };

const CARD_RATIO = 364 / 240;

/** A card as the game draws it (name, text, tier and type on the render), `width` CSS px wide. */
function CardRender({ card, width }: { card: PublicBuildCard; width: number }) {
  if (!card.image) return <span className="bg-build-card__missing">{card.name}</span>;
  const url = (scale: number) => publicResourceImageUrl(card.image, { width: width * scale });
  return <img src={url(1)} srcSet={`${url(1)} 1x, ${url(2)} 2x`} alt={card.text ? `${card.name}: ${card.text}` : card.name}
    width={width} height={Math.round(width * CARD_RATIO)} loading="lazy" decoding="async" />;
}

/** The types a build needs, each with its icon: «Демоны или Драконы» is one chip with both icons. */
function TribeChips({ build }: { build: PublicBuildRow }) {
  const needs = minimalNeeds(build);
  if (!needs.length) return <li className="bg-build-page__chip">Любые типы существ</li>;
  return <>{needs.map(races => <li key={races.join('-')} className="bg-build-page__chip">
    {races.map(race => <img key={race} src={lobbyTribeIcon(race)} alt="" width={22} height={22} />)}
    {races.map(lobbyTribeName).join(' или ')}
  </li>)}</>;
}

/** The figures in one strip: the tier mark, the average place large, the difficulty and the popularity. */
function Facts({ build, band, date }: { build: PublicBuildRow; band: PlacementBand | null; date: string | null }) {
  const place = build.avgPlacement === null ? null : build.avgPlacement.toFixed(2).replace('.', ',');
  return <section className="bg-build-page__facts" aria-label="Показатели сборки">
    <dl>
      <div><dt>Тир</dt><dd><TierBadge tier={build.tier} size="md" /></dd></div>
      {place && <div><dt>Среднее место</dt><dd><span className="bg-hero-row__place" data-band={band ?? undefined}>{place}</span></dd></div>}
      {build.difficulty && <div><dt>Сложность</dt><dd>{build.difficulty}</dd></div>}
      {build.popularity !== null && <div><dt>Популярность</dt><dd>{build.popularity.toFixed(1).replace('.', ',')}%</dd></div>}
    </dl>
    <p>Соло, данные Firestone{date ? `, обновлено ${date}` : ''}. Доля первых мест, топ-4 и число игр — в тир-листе по подписке.</p>
  </section>;
}

/** The key minions large: the build stands on them, so they are what to look for first. */
function KeyCards({ build }: { build: PublicBuildRow }) {
  if (!build.coreCards.length) return null;
  return <section className="bg-build-page__section" aria-labelledby="bg-build-core">
    <header className="bg-build-page__section-head">
      <h2 id="bg-build-core">Ключевые существа</h2>
      <p>Сборка держится на них: берите их в первую очередь.</p>
    </header>
    <ul className="bg-build-page__core">
      {build.coreCards.map(card => <li key={card.dbfId}>
        <CardRender card={card} width={190} />
        {card.tavernTier ? <span>Таверна {card.tavernTier}</span> : null}
      </li>)}
    </ul>
  </section>;
}

/** Every card of the build by the tavern tier it is bought at, the key ones in a gold frame. */
function TavernPath({ build }: { build: PublicBuildRow }) {
  const cards = [...build.coreCards.map(card => ({ card, core: true })), ...build.additionalCards.map(card => ({ card, core: false }))];
  const tiers = [...new Set(cards.map(({ card }) => card.tavernTier ?? 0))].sort((left, right) => left - right);
  return <section className="bg-build-page__section" aria-labelledby="bg-build-path">
    <header className="bg-build-page__section-head">
      <h2 id="bg-build-path">Путь по таверне</h2>
      <p>Что брать на каждом уровне таверны. Ключевые существа — в золотой рамке.</p>
    </header>
    <ol className="bg-build-page__path">
      {tiers.map(tier => <li key={tier} className="bg-build-page__tier">
        <h3>{tier ? <><img src={`/bg-legacy/assset/tier${tier}-80.webp`} alt="" width={40} height={46} />Таверна {tier}</> : 'Уровень не указан'}</h3>
        <ul className="bg-build-page__cards">
          {cards.filter(({ card }) => (card.tavernTier ?? 0) === tier).map(({ card, core }) =>
            <li key={card.dbfId} className={core ? 'bg-build-page__card bg-build-page__card--core' : 'bg-build-page__card'}>
              <CardRender card={card} width={136} />
              {core && <small>ключевое</small>}
            </li>)}
        </ul>
      </li>)}
    </ol>
  </section>;
}

/** Firestone's community tips, in English, with the author: when to commit and how to play it out. */
function Tips({ build }: { build: PublicBuildRow }) {
  if (!build.tips?.length) return null;
  return <section className="bg-build-page__section" aria-labelledby="bg-build-tips">
    <header className="bg-build-page__section-head">
      <h2 id="bg-build-tips">Как играть</h2>
      <p>Советы игроков Firestone, на английском.</p>
    </header>
    {build.tips.map(tip => <figure key={`${tip.author}-${tip.date}-${tip.text.slice(0, 20)}`} className="bg-build-page__tip">
      {tip.whenToCommit && <p className="bg-build-page__commit"><b>Когда переходить:</b> <span lang="en">{tip.whenToCommit}</span></p>}
      <blockquote lang="en">{tip.text}</blockquote>
      <figcaption>— {tip.author}{tip.date ? `, ${tip.date}` : ''}</figcaption>
    </figure>)}
  </section>;
}

function Related({ related }: { related: readonly RelatedBuild[] }) {
  if (!related.length) return null;
  return <section className="bg-build-page__section" aria-labelledby="bg-build-related">
    <header className="bg-build-page__section-head">
      <h2 id="bg-build-related">Похожие сборки</h2>
      <p>Сначала с теми же типами существ, затем лучшие по среднему месту.</p>
    </header>
    <ol className="bg-hero-rows bg-build-page__related">
      {related.map(({ build, band }) => <BattlegroundBuildRow key={build.key} build={build} band={band} />)}
    </ol>
  </section>;
}

/** `/battlegrounds/builds/<name>/`: one Firestone build, its figures, its key minions, the tavern path and the players' tips. */
export function BattlegroundBuildPageClient({ build, title, band, updatedAt, related }: {
  build: PublicBuildRow; title: string; band: PlacementBand | null; updatedAt: string | null; related: readonly RelatedBuild[];
}) {
  const access = usePublicAccess();
  const date = updatedAt ? new Date(updatedAt).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', timeZone: 'Europe/Moscow' }) : null;
  return <PublicPageShell activeTab="bg-tier-list" pathname="/battlegrounds/tier-list/" access={access} navigate={navigate} wide>
    <article className="bg-build-page">
      <nav className="bg-build-page__crumbs" aria-label="Навигация">
        <a href="/battlegrounds/">Поля сражений</a><span aria-hidden="true">›</span><a href="/battlegrounds/tier-list/">Тир-лист сборок</a>
      </nav>
      <header className="traditional-mode-banner page-banner--compact bg-build-page__banner">
        <div className="traditional-mode-banner__copy">
          <h1>{title}</h1>
          <ul className="bg-build-page__chips" aria-label="Типы существ и сложность">
            <TribeChips build={build} />
          </ul>
        </div>
      </header>
      <Facts build={build} band={band} date={date} />
      <KeyCards build={build} />
      <TavernPath build={build} />
      <Tips build={build} />
      <Related related={related} />
      <nav className="bg-build-page__next" aria-label="Другие страницы сборок">
        <a href="/battlegrounds/lobby/"><img src="/menu/icons/bg-lobby-80.webp" alt="" width={40} height={40} />
          <span><b>Подобрать сборку под лобби</b>Отметьте пять типов своей партии</span></a>
        <a href="/battlegrounds/tier-list/"><img src="/menu/icons/bg-tier-list-80.webp" alt="" width={40} height={40} />
          <span><b>Все сборки по тирам</b>Тир-лист сборок Полей сражений</span></a>
      </nav>
    </article>
  </PublicPageShell>;
}
