import { notFound } from 'next/navigation';
import { playerDeckMetadata } from '@/apps/public-web/lib/playerCabinetRoutes';
import { DECK_ID_PATTERN } from '@/shared/playerCabinetIds';
import { PlayerCabinetDeckPage } from '@/apps/public-web/ui/PlayerCabinetConstructedPages';

type Props = { params: Promise<{ deckId: string }> };

/** Answers the real 404 (a malformed id or a deck the viewer never played) before the response starts. */
export async function generateMetadata({ params }: Props) {
  return playerDeckMetadata('standard', (await params).deckId);
}

export default async function Page({ params }: Props) {
  const { deckId } = await params;
  if (!DECK_ID_PATTERN.test(deckId)) notFound();
  return <PlayerCabinetDeckPage format="standard" deckId={deckId} />;
}
