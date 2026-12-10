import { playerCabinetMetadata } from '@/apps/public-web/lib/playerCabinetMetadata';
import { PlayerCabinetPlaceholderPage } from '@/apps/public-web/ui/PlayerCabinetPages';

export const metadata = playerCabinetMetadata('Вольный');

export default function Page() {
  return <PlayerCabinetPlaceholderPage section="wild" />;
}
