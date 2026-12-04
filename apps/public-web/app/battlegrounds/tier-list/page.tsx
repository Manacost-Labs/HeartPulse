import '@/src/route-parchment.css';
import '@/src/features/TraditionalModeBanner.css';
import { BattlegroundTierListPageClient } from '@/apps/public-web/ui/BattlegroundTierListPageClient';
import { printedOpenBuilds } from '@/apps/public-web/lib/publicBattlegroundBuildsData';
import { bgBuildAnchor } from '@/src/features/battlegroundTierListItems';
import { seoStaticPageMetadata } from '@/apps/public-web/lib/seoPageMetadata';
import { battlegroundBuildsSeoValues } from '@/apps/public-web/lib/seoDataValues';
import { loadPublicBattlegroundBuilds } from '@/apps/public-web/lib/publicBattlegroundBuilds';
import { SeoStructuredData } from '@/apps/public-web/ui/SeoStructuredData';
import { battlegroundBuildTitle } from '@/apps/public-web/lib/publicBattlegroundBuildTitle';

// Prerendered and cheap to prefetch: the open builds (Firestone strategies by tier with their average place, and
// HSReplay compositions with key minions and an example board) are read here from Express's anonymous projection
// and shown in the subscriber's tier list; the minion, spell and trinket lists load in the browser for subscribers only.
// nginx sends query robots as X-Robots-Tag. Regeneration picks up runtime switches; a failed read keeps
// the last good copy instead of an empty page.
export const revalidate = 300;
export const generateMetadata = seoStaticPageMetadata('/battlegrounds/tier-list', 'HearthPulse — тир-лист Полей сражений',
  async () => battlegroundBuildsSeoValues(await loadPublicBattlegroundBuilds('strategies', false)
    ?? await loadPublicBattlegroundBuilds('compositions', false), Date.now()));

export default async function Page() {
  // Firestone's strategies are the default list (they carry the average place); HSReplay's compositions are the
  // second source of the same tab. A list that fails to read stays out; the other still shows.
  const [strategies, compositions] = await Promise.all([
    loadPublicBattlegroundBuilds('strategies', false), loadPublicBattlegroundBuilds('compositions', false),
  ]);
  // Regenerating at runtime with neither list throws: Next keeps the copy it has (only the build prints none).
  if (!strategies && !compositions && process.env.NEXT_PHASE !== 'phase-production-build') {
    throw new Error('Open Battlegrounds builds unavailable: the earlier copy stays');
  }
  const printed = strategies ?? compositions;
  return <>
    <SeoStructuredData path="/battlegrounds/tier-list" data={printed}
      items={printed ? printedOpenBuilds(printed).map(build => ({
        name: battlegroundBuildTitle(build.title), url: `https://hearthpulse.net/battlegrounds/tier-list/#${bgBuildAnchor(build)}`,
      })) : undefined} />
    <BattlegroundTierListPageClient strategies={strategies} compositions={compositions} />
  </>;
}
