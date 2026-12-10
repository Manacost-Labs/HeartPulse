import { notFound } from 'next/navigation';
import { playerCabinetMetadata } from '@/apps/public-web/lib/playerCabinetMetadata';
import { DECK_ID_PATTERN } from '@/shared/playerCabinetIds';
import { PlayerCabinetPlaceholderPage } from '@/apps/public-web/ui/PlayerCabinetPages';

type Props = { params: Promise<{ deckId: string }> };

export const metadata = playerCabinetMetadata('Колода — Вольный');

export default async function Page({ params }: Props) {
  const { deckId } = await params;
  if (!DECK_ID_PATTERN.test(deckId)) notFound();
  return <PlayerCabinetPlaceholderPage section="wild" detail="колода" />;
}
