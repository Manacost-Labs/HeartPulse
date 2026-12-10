import { notFound } from 'next/navigation';
import { playerCabinetMetadata } from '@/apps/public-web/lib/playerCabinetMetadata';
import { GAME_ID_PATTERN } from '@/shared/playerCabinetIds';
import { PlayerCabinetPlaceholderPage } from '@/apps/public-web/ui/PlayerCabinetPages';

type Props = { params: Promise<{ gameId: string }> };

export const metadata = playerCabinetMetadata('Игра');

export default async function Page({ params }: Props) {
  const { gameId } = await params;
  if (!GAME_ID_PATTERN.test(gameId)) notFound();
  return <PlayerCabinetPlaceholderPage section="games" detail="игра" />;
}
