'use client';

import { MatchupHeatmap } from '@/src/features/playerStats/MatchupHeatmap';
import '@/src/features/playerStats/ProfileStats.css';
import { CabinetConstructedPage, CabinetDeckPage, PROFILE_STATS_TEXT, type ConstructedStats } from '@/src/modules/playerStats/public';

type Format = 'standard' | 'wild';

// The account statistics' heat grid (own class × opponent class), reused as is.
const matchupGrid = (stats: ConstructedStats) => <MatchupHeatmap stats={stats} text={PROFILE_STATS_TEXT.ru} />;

/** `/me/standard/` and `/me/wild/`: one page for both formats. */
export function PlayerCabinetConstructedPage({ format }: { format: Format }) {
  return <CabinetConstructedPage format={format} matchupGrid={matchupGrid} />;
}

/** `/me/<format>/decks/<deckId>/`; the route has checked `deckId`. */
export function PlayerCabinetDeckPage({ format, deckId }: { format: Format; deckId: string }) {
  return <CabinetDeckPage format={format} deckId={deckId} />;
}
