'use client';

import { PublicPageShell } from '@/src/app/shell/PublicPageShell';
import { TierBadge } from '@/src/modules/arenaTierList/public';
import { publicResourceImageUrl } from '@/src/publicResourceUrl';
import type { PlacementBand } from '@/src/features/battlegroundPlacementBands';
import { LOBBY_TRIBES, minimalNeeds } from '@/src/features/battlegroundLobby';
import type { PublicBuildCard, PublicBuildRow } from '@/apps/public-web/lib/publicBattlegroundBuildsData';
import { usePublicAccess } from './usePublicAccess';
import { navigate } from './navigation';
import '@/src/features/BattlegroundHeroRows.css';
import './BattlegroundBuildPage.css';

const tribeName = (code: string) => LOBBY_TRIBES.find(tribe => tribe.code === code)?.name ?? code;

function CardTile({ card, core }: { card: PublicBuildCard; core: boolean }) {
  const picture = card.frame ?? card.image;
  return <li className={core ? 'bg-build-page__card bg-build-page__card--core' : 'bg-build-page__card'}>
    {picture && <img src={publicResourceImageUrl(picture, { width: 240 })} alt="" width={120} height={166} loading="lazy" decoding="async" />}
    <span>{card.name}</span>
    {core && <small>ключевое</small>}
  </li>;
}

/** The build's cards by the tavern tier they are bought at: what to look for at each tier, the key ones marked. */
function TavernPath({ build }: { build: PublicBuildRow }) {
  const cards = [...build.coreCards.map(card => ({ card, core: true })), ...build.additionalCards.map(card => ({ card, core: false }))];
  const tiers = [...new Set(cards.map(({ card }) => card.tavernTier ?? 0))].sort((left, right) => left - right);
  return <section className="bg-build-page__section" aria-labelledby="bg-build-path">
    <h2 id="bg-build-path">Путь к сборке</h2>
    <p className="bg-build-page__note">Что искать на каждом уровне таверны. Ключевые существа отмечены.</p>
    {tiers.map(tier => <div key={tier} className="bg-build-page__tier">
      <h3>{tier ? <><img src={`/bg-legacy/assset/tier${tier}-80.webp`} alt="" width={28} height={32} />Таверна {tier}</> : 'Уровень не указан'}</h3>
      <ul className="bg-build-page__cards">
        {cards.filter(({ card }) => (card.tavernTier ?? 0) === tier).map(({ card, core }) => <CardTile key={card.dbfId} card={card} core={core} />)}
      </ul>
    </div>)}
  </section>;
}

function Tips({ build }: { build: PublicBuildRow }) {
  if (!build.tips?.length) return null;
  return <section className="bg-build-page__section" aria-labelledby="bg-build-tips">
    <h2 id="bg-build-tips">Как играть</h2>
    <p className="bg-build-page__note">Советы игроков Firestone, на английском.</p>
    {build.tips.map(tip => <figure key={`${tip.author}-${tip.date}-${tip.text.slice(0, 20)}`} className="bg-build-page__tip">
      {tip.whenToCommit && <p className="bg-build-page__commit"><b>Когда переходить:</b> <span lang="en">{tip.whenToCommit}</span></p>}
      <blockquote lang="en">{tip.text}</blockquote>
      <figcaption>— {tip.author}{tip.date ? `, ${tip.date}` : ''}</figcaption>
    </figure>)}
  </section>;
}

/** `/battlegrounds/builds/<name>/`: one Firestone build, its figures, the tavern path and the players' tips. */
export function BattlegroundBuildPageClient({ build, title, band, updatedAt }: {
  build: PublicBuildRow; title: string; band: PlacementBand | null; updatedAt: string | null;
}) {
  const access = usePublicAccess();
  const needs = minimalNeeds(build).map(races => races.map(tribeName).join(' или '));
  const place = build.avgPlacement === null ? null : build.avgPlacement.toFixed(2).replace('.', ',');
  const date = updatedAt ? new Date(updatedAt).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', timeZone: 'Europe/Moscow' }) : null;
  return <PublicPageShell activeTab="bg-tier-list" pathname="/battlegrounds/tier-list/" access={access} navigate={navigate} wide>
    <article className="bg-build-page space-y-5">
      <a className="bg-build-page__back" href="/battlegrounds/tier-list/">← Все сборки</a>
      <header className="traditional-mode-banner page-banner--compact">
        <div className="traditional-mode-banner__copy">
          <h1>{title}</h1>
          <p>{[needs.length ? needs.join(' + ') : 'Без типа', build.difficulty].filter(Boolean).join(' · ')}</p>
        </div>
      </header>
      <dl className="bg-build-page__facts">
        <div><dt>Тир</dt><dd><TierBadge tier={build.tier} small /></dd></div>
        {place && <div><dt>Среднее место</dt><dd><span className="bg-hero-row__place" data-band={band ?? undefined}>{place}</span></dd></div>}
        {build.popularity !== null && <div><dt>Популярность</dt><dd>{build.popularity.toFixed(1).replace('.', ',')}%</dd></div>}
        {build.difficulty && <div><dt>Сложность</dt><dd>{build.difficulty}</dd></div>}
      </dl>
      <p className="bg-build-page__note">Соло, данные Firestone{date ? `, обновлено ${date}` : ''}. Доля первых мест, топ-4 и число игр — в тир-листе по подписке.</p>
      <TavernPath build={build} />
      <Tips build={build} />
      <p className="bg-build-page__links">
        <a href="/battlegrounds/lobby/">Подобрать сборку под лобби</a>
        <a href="/battlegrounds/tier-list/">Все сборки по тирам</a>
      </p>
    </article>
  </PublicPageShell>;
}
