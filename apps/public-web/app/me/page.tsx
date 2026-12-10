import { playerCabinetMetadata } from '@/apps/public-web/lib/playerCabinetMetadata';
import { PlayerCabinetOverviewPage } from '@/apps/public-web/ui/PlayerCabinetPages';

export const metadata = playerCabinetMetadata('Обзор');

export default function Page() {
  return <PlayerCabinetOverviewPage />;
}
