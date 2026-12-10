import { notFound } from 'next/navigation';
import { playerHeroMetadata } from '@/apps/public-web/lib/playerCabinetRoutes';
import { HERO_CARD_ID_PATTERN } from '@/shared/playerCabinetIds';
import { PlayerCabinetHeroPage } from '@/apps/public-web/ui/PlayerCabinetBattlegroundsPages';

type Props = { params: Promise<{ heroCardId: string }> };

/** Answers the real 404 of a malformed id before the response starts. */
export async function generateMetadata({ params }: Props) {
  return playerHeroMetadata((await params).heroCardId);
}

export default async function Page({ params }: Props) {
  const { heroCardId } = await params;
  if (!HERO_CARD_ID_PATTERN.test(heroCardId)) notFound();
  return <PlayerCabinetHeroPage heroCardId={heroCardId} />;
}
