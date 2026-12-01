import { seoDataDate } from '@/apps/public-web/lib/seoDataDate';
import type { OpenArchetypeBuild, OpenArchetypeCard } from '@/apps/public-web/lib/publicArchetypeTeaserData';
import { DeckCodeReveal } from '@/src/features/deckViews/DeckCodeReveal';
import { ruPercent } from '@/src/features/constructedStatFormat';
import { ArchetypeOpenBuildCopy } from './ArchetypeOpenBuildCopy';

const number = (value: number, digits: number) => value.toLocaleString('ru-RU', { maximumFractionDigits: digits });

/**
 * One open build: winrate, games, date, the card list linked to the card
 * pages of the archetype's format, and the deck code (folded). The server prints the
 * first page; «Загрузить ещё» renders the next ones with the same markup.
 */
export function ArchetypeOpenBuild({ build, title, format, now }: {
  build: OpenArchetypeBuild; title: string; format: 'standard' | 'wild'; now: number;
}) {
  const date = seoDataDate(build.updatedAt, now);
  return <article className="archetype-open-build">
    <h3>{title}</h3>
    <dl>
      <div><dt>Винрейт</dt><dd>{ruPercent(build.winrate)}</dd></div>
      <div><dt>Игры</dt><dd>{build.games === null ? '—' : number(build.games, 0)}</dd></div>
      <div><dt>Данные на</dt><dd>{date ? <time dateTime={date.iso}>{date.date}</time> : '—'}</dd></div>
    </dl>
    {build.cards ? <OpenBuildCards cards={build.cards} title={title} format={format} /> : null}
    <DeckCodeReveal deckCode={build.deckCode} />
    <ArchetypeOpenBuildCopy deckCode={build.deckCode} title={title} />
  </article>;
}

/** An open build's card list, mana cost first, each card linked to its page; the class pages and the deck hub print it. */
export function OpenBuildCards({ cards, title, format }: { cards: readonly OpenArchetypeCard[]; title: string; format: 'standard' | 'wild' }) {
  return <ol className="archetype-open-build__cards" aria-label={`Карты: ${title}`}>
    {/* Card ids are checked by the page's allowlist (`[A-Za-z0-9_]`); only a card of the format's catalog has a page. */}
    {cards.map((card, index) => <li key={card.id ?? `unknown-${index}`} data-cost={card.cost ?? '?'}>
      <span>{card.hasPage && card.id ? <a href={`/standard/cards/${format}/${encodeURIComponent(card.id)}/`}>{card.name}</a>
        : card.name ?? 'Неизвестная карта'}{card.count > 1 ? ` ×${card.count}` : ''}</span>
    </li>)}
  </ol>;
}
