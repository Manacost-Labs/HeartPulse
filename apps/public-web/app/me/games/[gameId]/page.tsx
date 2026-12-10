import { notFound } from 'next/navigation';
import { playerGameMetadata } from '@/apps/public-web/lib/playerCabinetRoutes';
import { GAME_ID_PATTERN } from '@/shared/playerCabinetIds';
import { PlayerCabinetGamePage } from '@/apps/public-web/ui/PlayerCabinetArenaGamesPages';

type Props = { params: Promise<{ gameId: string }> };

/** Answers the real 404 (a malformed id or another account's game) before the response starts. */
export async function generateMetadata({ params }: Props) {
  return playerGameMetadata((await params).gameId);
}

export default async function Page({ params }: Props) {
  const { gameId } = await params;
  if (!GAME_ID_PATTERN.test(gameId)) notFound();
  return <PlayerCabinetGamePage gameId={gameId} />;
}
