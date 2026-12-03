import './BattlegroundBuildsPublicList.css';
import { seoDataDate } from '@/apps/public-web/lib/seoDataDate';
import { battlegroundBuildTitle, battlegroundBuildTribe, isRussianText } from '@/apps/public-web/lib/publicBattlegroundBuildTitle';
import type { BuildTier, PublicBattlegroundBuilds, PublicBuildCard, PublicBuildRow } from '@/apps/public-web/lib/publicBattlegroundBuildsData';
import { BattlegroundBuildTierBadge } from './BattlegroundBuildTierBadge';
import { publicResourceImageUrl } from '@/src/publicResourceUrl';

const TIERS: readonly BuildTier[] = ['S', 'A', 'B', 'C', 'D'];
const BUILDER_HREF = '/battlegrounds/tier-builder/';
const number = (value: number, digits: number) => value.toFixed(digits).replace('.', ',');

/** The page's anchor for a build, also the address its JSON-LD list entry points at. */
export const buildAnchor = (build: Pick<PublicBuildRow, 'key'>) => `build-${build.key}`;

function Minion({ card }: { card: PublicBuildCard }) {
  return <li>
    {/* A 256 px card PNG (150 KB) drawn 40 px wide: the proxy's smallest WebP (96 px). */}
    {card.image ? <img src={publicResourceImageUrl(card.image, { width: 96 })} alt="" width={40} height={40} loading="lazy" decoding="async" /> : null}
    <span>{card.name}</span>
  </li>;
}

function Build({ build, source }: { build: PublicBuildRow; source: string }) {
  const anchor = buildAnchor(build);
  // The tribe of the build's own name wins: the source's archetype field is sometimes another tribe.
  const facts = ([
    ['Тип', battlegroundBuildTribe(build.title) ?? build.archetype],
    ['Сложность', build.difficulty?.toLowerCase()],
    ['Среднее место', build.avgPlacement === null ? null : number(build.avgPlacement, 2)],
    ['Популярность', build.popularity === null ? null : `${number(build.popularity, 1)}%`],
  ] satisfies Array<[string, string | null | undefined]>).filter((fact): fact is [string, string] => Boolean(fact[1]));
  // Firestone writes its advice in English: the Russian facts lead, the original stays one click away.
  const foreign = build.description && !isRussianText(build.description) ? build.description : null;
  return <li><article id={anchor} aria-labelledby={`${anchor}-title`}>
    <h3 id={`${anchor}-title`}>{battlegroundBuildTitle(build.title)}</h3>
    {facts.length ? <dl className="bg-builds-public__facts">
      {facts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
    </dl> : null}
    {build.description && !foreign ? <p>{build.description}</p> : null}
    <ul className="bg-builds-public__minions" aria-label="Ключевые существа">
      {build.coreCards.map(card => <Minion key={card.dbfId} card={card} />)}
    </ul>
    {build.additionalCards.length
      ? <p className="bg-builds-public__more">Пример стола дополняют: {build.additionalCards.map(card => card.name).join(', ')}.</p>
      : null}
    {foreign ? <details className="bg-builds-public__original">
      <summary>{`Описание из ${source || 'источника'} (на английском)`}</summary>
      <p lang="en">{foreign}</p>
    </details> : null}
    <a className="bg-builds-public__builder" href={BUILDER_HREF}>Собрать в конструкторе</a>
  </article></li>;
}

/**
 * What a guest and a robot get on `/battlegrounds/tier-list/` and `/battlegrounds/strategies/` in the server
 * HTML: every build of the base slice by tier, with its key minions, the conditions for going into it, an
 * example of the board, the base-range average place and popularity, and a link to the builder. The same
 * markup for everyone; the closed part (narrow rating ranges, fork analysis, trinkets by range) lives in
 * `.paywalled-builds` (see the page's JSON-LD). `null` is a list the source could not give.
 */
export function BattlegroundBuildsPublicList({ data }: { data: PublicBattlegroundBuilds | null }) {
  if (!data) return <p className="bg-builds-public" role="status">Сборки временно недоступны. Попробуйте позже.</p>;
  const date = seoDataDate(data.updatedAt, Date.now());
  return <div className="bg-builds-public">
    <p>
      {date ? <>Данные на <time dateTime={date.iso}>{`${date.date}, ${date.time} МСК`}</time></> : 'Дата обновления неизвестна'}
      {data.source ? ` · источник ${data.source}` : ''}
    </p>
    {TIERS.map(tier => {
      const builds = data.builds.filter(build => build.tier === tier);
      return builds.length ? <section key={tier} id={`tier-${tier.toLowerCase()}`} aria-labelledby={`tier-${tier.toLowerCase()}-title`}>
        <h2 id={`tier-${tier.toLowerCase()}-title`}><BattlegroundBuildTierBadge tier={tier} small /> Тир {tier}</h2>
        <ul className="bg-builds-public__list">{builds.map(build => <Build key={build.key} build={build} source={data.source} />)}</ul>
      </section> : null;
    })}
  </div>;
}
