'use client';

import { PublicPageShell } from '@/src/app/shell/PublicPageShell';
import type { PublicBattlegroundBuilds } from '@/apps/public-web/lib/publicBattlegroundBuildsData';
import { usePublicAccess } from './usePublicAccess';
import { BattlegroundLobby } from './BattlegroundLobby';
import { navigate } from './navigation';
// The Battlegrounds parchment instead of the shell's blue dashboard veil, as on the other pages of the mode.
import '@/src/battlegrounds-shell.css';

/** `/battlegrounds/lobby/`: the same page for every visitor, on the open builds. */
export function BattlegroundLobbyPageClient({ builds }: { builds: PublicBattlegroundBuilds | null }) {
  const access = usePublicAccess();
  return <PublicPageShell activeTab="bg-lobby" pathname="/battlegrounds/lobby/" access={access} navigate={navigate} wide>
    <section className="space-y-5">
      <header className="traditional-mode-banner page-banner--compact">
        <div className="traditional-mode-banner__copy">
          <h1>Сборки под ваше лобби</h1>
          <p>Отметьте пять типов существ своей партии: останутся сборки, которые в ней можно собрать.</p>
        </div>
      </header>
      <BattlegroundLobby builds={builds} />
    </section>
  </PublicPageShell>;
}
