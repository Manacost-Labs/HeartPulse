import { battlegroundBuildPath } from '@/src/features/battlegroundBuildPaths';
import type { PlacementBand } from '@/src/features/battlegroundPlacementBands';
import { buildTribesLabel } from '@/src/features/battlegroundLobby';
import { BattlegroundArtCrop } from '@/src/features/BattlegroundArtCrop';
import { bgBuildAnchor } from '@/src/features/battlegroundTierListItems';
import { battlegroundBuildTitle } from '@/apps/public-web/lib/publicBattlegroundBuildTitle';
import type { PublicBuildRow } from '@/apps/public-web/lib/publicBattlegroundBuildsData';
import '@/src/features/BattlegroundHeroRows.css';
import './BattlegroundsHub.css';

/**
 * One build in a list («Лобби», a build's «Похожие сборки»): its three key minions, the name, the types it needs
 * and its difficulty, the average place large and coloured by its band. A link to the build's page.
 */
export function BattlegroundBuildRow({ build, band }: { build: PublicBuildRow; band: PlacementBand | null }) {
  return <li>
    <a className="bg-hero-row bg-build-row" href={battlegroundBuildPath(build.key) ?? `/battlegrounds/tier-list/#${bgBuildAnchor(build)}`}>
      <span className="bg-build-row__cards" aria-hidden="true">
        {build.coreCards.slice(0, 3).map(card => card.image
          && <BattlegroundArtCrop key={card.dbfId} image={card.image} kind="minion" size={32} className="bg-build-row__card" />)}
      </span>
      <span className="bg-hero-row__name">{battlegroundBuildTitle(build.title)}</span>
      <span className="bg-hero-row__facts">{[buildTribesLabel(build) ?? 'Без типа', build.difficulty].filter(Boolean).join(' · ')}</span>
      <span className="bg-hero-row__place" data-band={band ?? undefined}>
        <span className="sr-only">Среднее место </span>{build.avgPlacement === null ? '—' : build.avgPlacement.toFixed(2).replace('.', ',')}
      </span>
    </a>
  </li>;
}
