import { playerCabinetMetadata } from '@/apps/public-web/lib/playerCabinetMetadata';
import { PlayerCabinetConstructedPage } from '@/apps/public-web/ui/PlayerCabinetConstructedPages';

export const metadata = playerCabinetMetadata('Стандарт');

export default function Page() {
  return <PlayerCabinetConstructedPage format="standard" />;
}
