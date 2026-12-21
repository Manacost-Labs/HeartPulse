import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import '@/src/route-parchment.css';
import './replay.css';
import { loadPublicReplay } from '@/apps/public-web/lib/publicReplay';
import { replay3dReady } from '@/apps/public-web/lib/replay3dFiles';
import { replayShareText, replayUrls } from '@/apps/public-web/lib/replayShare';
import { MadeWithHearthpulse } from '@/apps/public-web/ui/MadeWithHearthpulse';
import { ReplayTurnButton, ReplayViewer } from '@/apps/public-web/ui/Replay3DPlayer';
import { SharedPageShell } from '@/apps/public-web/ui/SharedPageShell';

type Props = { params: Promise<{ id: string }> };
export const dynamic = 'force-dynamic';

async function resolveReplay(params: Props['params']) {
  const { id } = await params;
  const replay = await loadPublicReplay(id);
  if (!replay) notFound();
  return replay;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const replay = await resolveReplay(params);
  if (replay === 'unavailable') return { title: 'Реплей — HearthPulse', robots: { index: false, follow: false } };
  const { title, description } = replayShareText(replay);
  const urls = replayUrls(replay.id);
  const image = { url: urls.image, width: 1200, height: 630, alt: title };
  // A player's game, shared by link: not for search engines, but with a rich preview in chats (Telegram, Discord, VK).
  return {
    title: `${title} — реплей Hearthpulse`,
    description,
    robots: { index: false, follow: false },
    alternates: {
      canonical: urls.page,
      types: { 'application/json+oembed': `https://hearthpulse.net/embed/oembed/?url=${encodeURIComponent(urls.page)}` },
    },
    openGraph: { type: 'website', siteName: 'Hearthpulse', locale: 'ru_RU', url: urls.page, title, description, images: [image] },
    twitter: { card: 'summary_large_image', title, description, images: [image] },
  };
}

const SIDE: Record<string, string> = { you: 'Вы', opponent: 'Соперник', game: '' };

/** A game shared from the Hearthpulse app (plan 2.2): the summary and a turn-by-turn timeline, as the player saw it. */
export default async function Page({ params }: Props) {
  const replay = await resolveReplay(params);
  if (replay === 'unavailable') {
    return (
      <SharedPageShell pathname="/replay/">
        <div className="replay-page">
          <h1>Реплей временно недоступен</h1>
          <p className="replay-page__note">Сайт сейчас перегружен. Обновите страницу через минуту.</p>
        </div>
      </SharedPageShell>
    );
  }
  const { summary } = replay;
  const bg = replay.kind === 'battlegrounds';
  const player3d = await replay3dReady();
  return (
    <SharedPageShell pathname={`/replay/${replay.id}/`}>
    <div className="replay-page">
      <header className="replay-page__head">
        <h1>{summary.mode} · {summary.heroName}</h1>
        <p className="replay-page__meta">
          {bg && summary.placement > 0 ? `${summary.placement}-е место` : summary.result || 'Итог неизвестен'}
          {!bg && summary.opponentHeroName ? ` против ${summary.opponentHeroName}` : ''}
          {summary.opponentArchetype ? ` (${summary.opponentArchetype})` : ''}
          {summary.turns ? ` · ${summary.turns} ход.` : ''} · {new Date(replay.createdAt).toLocaleDateString('ru-RU')}
        </p>
        <p className="replay-page__note">
          В записи видно то, что видел игрок во время матча. Имена игроков и BattleTag скрыты.
        </p>
      </header>
      <ReplayViewer id={replay.id} enabled={player3d}>
        {bg && summary.finalBoard.length > 0 && (
          <section className="replay-page__board" aria-label="Итоговый стол">
            <h2>Итоговый стол</h2>
            <ul>{summary.finalBoard.map((minion, index) => (
              <li key={index} className={minion.golden ? 'is-golden' : undefined}>{minion.name} <span>{minion.attack}/{minion.health}</span></li>
            ))}</ul>
          </section>
        )}
        <section className="replay-page__timeline" aria-label="Ход игры">
          {replay.turns.map((turn, index) => (
            <details key={index} open={index < 3}>
              <summary>{turn.title}</summary>
              {player3d && <ReplayTurnButton turn={turn.turn} title={turn.title} side={turn.side} />}
              <ol>{turn.steps.map((step, stepIndex) => (
                <li key={stepIndex} data-side={step.side}>{SIDE[step.side] ? <b>{SIDE[step.side]}: </b> : null}{step.text}</li>
              ))}</ol>
            </details>
          ))}
        </section>
      </ReplayViewer>
      <MadeWithHearthpulse />
    </div>
    </SharedPageShell>
  );
}
