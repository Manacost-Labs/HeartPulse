import { playerCabinetMetadata } from '@/apps/public-web/lib/playerCabinetMetadata';
import { PlayerCabinetHistoryPage } from '@/apps/public-web/ui/PlayerCabinetArenaGamesPages';

export const metadata = playerCabinetMetadata('История игр');

export default function Page() {
  return <PlayerCabinetHistoryPage />;
}
