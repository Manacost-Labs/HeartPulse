import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import '@/src/route-parchment.css';
import '@/src/features/TraditionalModeBanner.css';
import { buildEntityStructuredData } from '@/shared/entitySeoStructuredData';
import { battlegroundBuildKey, battlegroundBuildPath } from '@/src/features/battlegroundBuildPaths';
import { buildNeeds } from '@/src/features/battlegroundLobby';
import { placementBands } from '@/src/features/battlegroundPlacementBands';
import { INDEXABLE_ROBOTS } from '@/src/shared/seo/robots';
import { fitMetaDescription } from '@/src/shared/seo/metaDescription';
import { loadPublicBattlegroundBuilds } from '@/apps/public-web/lib/publicBattlegroundBuilds';
import { battlegroundBuildTitle } from '@/apps/public-web/lib/publicBattlegroundBuildTitle';
import type { PublicBuildRow } from '@/apps/public-web/lib/publicBattlegroundBuildsData';
import { BattlegroundBuildPageClient } from '@/apps/public-web/ui/BattlegroundBuildPageClient';

// A Firestone build's page, rendered on its first request and kept five minutes like the tier list it comes from.
export const revalidate = 300;

type Props = { params: Promise<{ slug: string }> };
const ORIGIN = 'https://hearthpulse.net';

const RELATED = 4;

/** Up to four other builds: those that share a type with this one first, then the rest, each by average place. */
function relatedBuilds(build: PublicBuildRow, builds: readonly PublicBuildRow[]): PublicBuildRow[] {
  const types = new Set(buildNeeds(build).flat());
  const byPlace = (left: PublicBuildRow, right: PublicBuildRow) => (left.avgPlacement ?? 9) - (right.avgPlacement ?? 9);
  const others = builds.filter(item => item.key !== build.key && item.avgPlacement !== null).sort(byPlace);
  const shares = (item: PublicBuildRow) => buildNeeds(item).flat().some(race => types.has(race));
  return [...others.filter(shares), ...others.filter(item => !shares(item))].slice(0, RELATED);
}

async function resolveBuild(params: Props['params']) {
  const key = battlegroundBuildKey((await params).slug);
  const data = key ? await loadPublicBattlegroundBuilds('strategies', false) : null;
  const build = data?.builds.find(item => item.key === key);
  const path = build && battlegroundBuildPath(build.key);
  if (!data || !build || !path) notFound();
  const bandOf = placementBands(data.builds.map(item => item.avgPlacement));
  const band = bandOf(build.avgPlacement);
  const related = relatedBuilds(build, data.builds).map(item => ({ build: item, band: bandOf(item.avgPlacement) }));
  const title = battlegroundBuildTitle(build.title);
  const place = build.avgPlacement === null ? null : build.avgPlacement.toFixed(2).replace('.', ',');
  const description = fitMetaDescription(`${title}: сборка Полей сражений Hearthstone (хс), тир ${build.tier}`
    + `${place ? `, среднее место ${place}` : ''}. Что брать на каждом уровне таверны и как играть.`);
  return { data, build, path, band, related, title, description, canonical: `${ORIGIN}${path}` };
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { title, description, canonical, build } = await resolveBuild(params);
  const pageTitle = `${title}: сборка Полей сражений`;
  const image = build.coreCards[0]?.image ? `${ORIGIN}${build.coreCards[0].image}` : undefined;
  return {
    title: pageTitle.length <= 46 ? `${pageTitle} | HearthPulse` : pageTitle, description,
    alternates: { canonical }, robots: INDEXABLE_ROBOTS,
    openGraph: { type: 'article', url: canonical, siteName: 'HearthPulse', locale: 'ru_RU', title: pageTitle, description,
      ...(image ? { images: [image] } : {}) },
  };
}

export default async function Page({ params }: Props) {
  const { data, build, band, related, title, description, canonical } = await resolveBuild(params);
  const structured = buildEntityStructuredData({
    canonical, title: `${title}: сборка Полей сражений`, description, origin: ORIGIN, entityFragment: 'build',
    image: build.coreCards[0]?.image ? `${ORIGIN}${build.coreCards[0].image}` : null,
    entity: {
      name: title, alternateName: build.title, description, inLanguage: 'ru',
      isPartOf: { '@type': 'VideoGame', name: 'Hearthstone: Поля сражений' },
      isBasedOn: { '@type': 'Dataset', name: 'Firestone: Battlegrounds Comps', url: 'https://www.firestoneapp.com/battlegrounds/comps' },
    },
    breadcrumbs: [
      { name: 'Главная', item: `${ORIGIN}/` },
      { name: 'Тир-лист Полей сражений', item: `${ORIGIN}/battlegrounds/tier-list/` },
      { name: title, item: canonical },
    ],
  });
  return <>
    <script type="application/ld+json" data-server-entity-jsonld data-entity-path={canonical.slice(ORIGIN.length)}
      dangerouslySetInnerHTML={{ __html: JSON.stringify(structured).replace(/</g, '\\u003c') }} />
    <BattlegroundBuildPageClient build={build} title={title} band={band} updatedAt={data.updatedAt} related={related} />
  </>;
}
