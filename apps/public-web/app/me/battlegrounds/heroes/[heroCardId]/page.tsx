import { notFound } from 'next/navigation';
import { playerCabinetMetadata } from '@/apps/public-web/lib/playerCabinetMetadata';
import { HERO_CARD_ID_PATTERN } from '@/shared/playerCabinetIds';
import { PlayerCabinetPlaceholderPage } from '@/apps/public-web/ui/PlayerCabinetPages';

type Props = { params: Promise<{ heroCardId: string }> };

export const metadata = playerCabinetMetadata('Герой — Поля сражений');

export default async function Page({ params }: Props) {
  const { heroCardId } = await params;
  if (!HERO_CARD_ID_PATTERN.test(heroCardId)) notFound();
  return <PlayerCabinetPlaceholderPage section="battlegrounds" detail="герой" />;
}
