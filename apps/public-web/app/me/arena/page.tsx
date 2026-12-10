import { playerCabinetMetadata } from '@/apps/public-web/lib/playerCabinetMetadata';
import { PlayerCabinetArenaPage } from '@/apps/public-web/ui/PlayerCabinetArenaGamesPages';

export const metadata = playerCabinetMetadata('Арена');

export default function Page() {
  return <PlayerCabinetArenaPage />;
}
