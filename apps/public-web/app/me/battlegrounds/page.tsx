import { playerCabinetMetadata } from '@/apps/public-web/lib/playerCabinetMetadata';
import { PlayerCabinetBattlegroundsPage } from '@/apps/public-web/ui/PlayerCabinetBattlegroundsPages';

export const metadata = playerCabinetMetadata('Поля сражений');

export default function Page() {
  return <PlayerCabinetBattlegroundsPage />;
}
