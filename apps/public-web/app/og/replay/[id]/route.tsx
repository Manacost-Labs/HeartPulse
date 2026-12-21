import 'server-only';
import { cachedOgImage, cardArt, loadLogo, loadTokenAsset, OG_COLORS, OgBrand, ogImageResponse } from '@/apps/public-web/lib/ogImage';
import { OgMinionBoard, requiredOgTokenAssets, type OgTokenAssets } from '@/apps/public-web/lib/ogMinionBoard';
import { loadPublicReplay, type PublicReplay } from '@/apps/public-web/lib/publicReplay';
import { replayShareText } from '@/apps/public-web/lib/replayShare';

export const dynamic = 'force-dynamic';

const RESULT_COLOR: Record<string, string> = { Win: OG_COLORS.win, Loss: OG_COLORS.loss };

async function loadBoardAssets(replay: PublicReplay): Promise<{ portraits: (string | null)[]; assets: OgTokenAssets }> {
  const board = replay.summary.finalBoard.slice(0, 7);
  if (replay.kind !== 'battlegrounds' || !board.length) return { portraits: [], assets: {} };
  const assetKeys = requiredOgTokenAssets(board);
  const [portraits, loaded] = await Promise.all([
    Promise.all(board.map(minion => cardArt(minion.cardId, 'portrait', 180))),
    Promise.all(assetKeys.map(async key => [key, await loadTokenAsset(key, 220)] as const)),
  ]);
  return { portraits, assets: Object.fromEntries(loaded) };
}

async function draw(replay: PublicReplay) {
  const { summary } = replay;
  const bg = replay.kind === 'battlegrounds';
  const hasBoard = bg && summary.finalBoard.length > 0;
  const heroWidth = hasBoard ? 260 : 300;
  const heroHeight = hasBoard ? 360 : 414;
  const [logo, hero, opponent, boardData] = await Promise.all([
    loadLogo(),
    summary.heroCardId ? cardArt(summary.heroCardId, 'full', heroWidth) : null,
    !bg && summary.opponentHeroCardId ? cardArt(summary.opponentHeroCardId, 'full', 300) : null,
    loadBoardAssets(replay),
  ]);
  const { title } = replayShareText(replay);
  const headline = bg ? (summary.placement ? `${summary.placement}-е место` : 'Поля сражений') : (summary.result || summary.mode);
  const color = bg ? (summary.placement && summary.placement <= 4 ? OG_COLORS.win : OG_COLORS.loss) : (RESULT_COLOR[summary.resultKey] ?? OG_COLORS.gold);
  const facts = [summary.mode, summary.turns ? `${summary.turns} ход.` : '', summary.opponentArchetype].filter(Boolean).join(' · ');
  const heroCard = (uri: string | null) => (uri
    ? <img src={uri} width={heroWidth} height={heroHeight} alt="" style={{ objectFit: 'contain' }} />
    : <div style={{ display: 'flex', width: heroWidth, height: heroHeight }} />);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', width: '100%', height: '100%', fontFamily: 'HSDisplay',
      background: `radial-gradient(circle at 50% 35%, #4a2f1c 0%, ${OG_COLORS.ink} 70%)`, color: OG_COLORS.gold }}>
      <div style={{ display: 'flex', flex: 1, alignItems: 'center', justifyContent: 'center', padding: hasBoard ? '20px 36px 8px' : '24px 48px 8px' }}>
        {heroCard(hero)}
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', flex: 1, padding: hasBoard ? '0 16px' : '0 24px' }}>
          <span style={{ fontSize: hasBoard ? 68 : 76, color, textAlign: 'center' }}>{headline}</span>
          <span style={{ fontSize: 34, marginTop: 8, textAlign: 'center', maxWidth: 780 }}>{bg ? summary.heroName : title.replace(/^[^:]*:\s*/, '')}</span>
          <span style={{ fontSize: 25, marginTop: 10, color: OG_COLORS.muted, textAlign: 'center', maxWidth: 560 }}>{facts}</span>
          {hasBoard ? (
            <OgMinionBoard minions={summary.finalBoard} portraits={boardData.portraits} assets={boardData.assets} tokenWidth={108} />
          ) : null}
        </div>
        {bg ? null : heroCard(opponent)}
      </div>
      <OgBrand logoUri={logo} caption="Реплей · hearthpulse.net" />
    </div>
  );
}

/** The link preview of `/replay/<id>/`: heroes, result and the final board, with the Hearthpulse brand. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await params;
  const replay = await loadPublicReplay(id);
  if (replay === 'unavailable') return new Response('Unavailable', { status: 503, headers: { 'Cache-Control': 'no-store', 'Retry-After': '60' } });
  if (!replay) return ogImageResponse(null);
  return ogImageResponse(await cachedOgImage(`replay:${id}`, () => draw(replay)));
}
