import { seoStaticPageMetadata } from '@/apps/public-web/lib/seoPageMetadata';
import { loadPublicBattlegroundHeroes } from '@/apps/public-web/lib/publicBattlegroundHeroes';
import { loadPublicBattlegroundBuilds } from '@/apps/public-web/lib/publicBattlegroundBuilds';
import { ModeHubPage } from '@/apps/public-web/ui/ModeHubPage';
import { battlegroundsHasRows } from '@/apps/public-web/ui/ModeHubNow';
import { BattlegroundsHubSummary } from '@/apps/public-web/ui/BattlegroundsHubSummary';

// The Battlegrounds hub: the best heroes and builds of the open data and the heroes' week of movement (subscribers),
// regenerated every five minutes (docs/specs/seo-query-clusters.md).
export const revalidate = 300;
export const generateMetadata = seoStaticPageMetadata('/battlegrounds', 'HearthPulse — Поля сражений Hearthstone');

export default async function Page() {
  const [{ solo, duos }, builds] = await Promise.all([loadPublicBattlegroundHeroes(), loadPublicBattlegroundBuilds('strategies', false)]);
  const heroes = battlegroundsHasRows(solo, duos);
  return <ModeHubPage hub="battlegrounds" updatedAt={(solo ?? duos)?.updatedAt} compact>
    {heroes || builds?.builds.length
      ? <BattlegroundsHubSummary solo={heroes ? solo : null} duos={heroes ? duos : null} builds={builds} /> : null}
  </ModeHubPage>;
}
