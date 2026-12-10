import { playerCabinetMetadata } from '@/apps/public-web/lib/playerCabinetMetadata';
import { PlayerCabinetPlaceholderPage } from '@/apps/public-web/ui/PlayerCabinetPages';

export const metadata = playerCabinetMetadata('Поля сражений');

export default function Page() {
  return <PlayerCabinetPlaceholderPage section="battlegrounds" />;
}
