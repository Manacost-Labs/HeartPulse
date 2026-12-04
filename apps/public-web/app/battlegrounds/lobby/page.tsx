import '@/src/route-parchment.css';
import '@/src/features/TraditionalModeBanner.css';
import { seoStaticPageMetadata } from '@/apps/public-web/lib/seoPageMetadata';
import { loadPublicBattlegroundBuilds } from '@/apps/public-web/lib/publicBattlegroundBuilds';
import { SeoStructuredData } from '@/apps/public-web/ui/SeoStructuredData';
import { BattlegroundLobbyPageClient } from '@/apps/public-web/ui/BattlegroundLobbyPageClient';

// The lobby picker: Firestone's open builds with their key minions' types (docs/specs/battleground-builders.md),
// prerendered and regenerated every five minutes; the picking and the minion pool happen in the browser. A lobby in
// the address (`?tribes=`) is not indexed (nginx sends the query robots header).
export const revalidate = 300;
export const generateMetadata = seoStaticPageMetadata('/battlegrounds/lobby', 'HearthPulse — сборки под лобби Полей сражений');

export default async function Page() {
  const builds = await loadPublicBattlegroundBuilds('strategies', false);
  // Regenerating at runtime without the list throws: Next keeps the copy it has (only the build prints none).
  if (!builds && process.env.NEXT_PHASE !== 'phase-production-build') {
    throw new Error('Open Battlegrounds builds unavailable: the earlier copy stays');
  }
  return <>
    <SeoStructuredData path="/battlegrounds/lobby" data={builds} />
    <BattlegroundLobbyPageClient builds={builds} />
  </>;
}
