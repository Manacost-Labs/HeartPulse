import 'server-only';
import { cache } from 'react';
import { extractBgFinalBoardFromHpr, mergeFinalBoardWithHpr } from '@/src/shared/ui/hprFinalBoard';
import { enrichBoardMinion, type BoardCardMeta, type BoardMinionCard } from '@/src/shared/ui/minionBoardModel';
import { replayModeLabel, replayResultLabel } from '@/src/shared/text/replayLabels';
import { fetchPublicExpress } from './expressApi';
import { battlegroundsTurns, constructedTurns, type ReplayTurn } from './replayTimeline';

export type { ReplayTurn, ReplayStep } from './replayTimeline';
export type PublicReplay = {
  id: string;
  kind: 'constructed' | 'battlegrounds';
  createdAt: string;
  /** Mode and result in Russian (result '' when unknown). */
  summary: { mode: string; result: string; turns: number; placement: number; heroName: string; opponentHeroName: string;
    opponentArchetype: string; finalBoard: BoardMinionCard[];
    /** Raw header values for previews and embeds: card ids for art, the result key for colour; '' when absent. */
    heroCardId: string; opponentHeroCardId: string; resultKey: string; deckCode: string };
  turns: ReplayTurn[];
};

const REPLAY_ID = /^[0-9A-Za-z]{10}$/;
const UNKNOWN = 'неизвестная карта';

type Payload = {
  id: string;
  kind: string;
  createdAt: string;
  header: { summary?: Record<string, unknown> };
  text: string;
  cardNames: Record<string, string>;
  cardMeta?: Record<string, BoardCardMeta>;
};

function isPayload(value: unknown): value is Payload {
  const fields = value as Partial<Payload> | null;
  return !!fields && typeof fields.id === 'string' && (fields.kind === 'constructed' || fields.kind === 'battlegrounds')
    && typeof fields.text === 'string' && typeof fields.createdAt === 'string' && !!fields.header && typeof fields.header === 'object'
    && !!fields.cardNames && typeof fields.cardNames === 'object';
}

/**
 * The replay for `/replay/<id>`: null for an unknown or deleted id, 'unavailable' when the API is busy or down (the page
 * says so instead of failing). Not cached, so a deleted replay is gone at once.
 */
export const loadPublicReplay = cache(async (id: string): Promise<PublicReplay | 'unavailable' | null> => {
  if (!REPLAY_ID.test(id)) return null;
  let response: Response;
  try {
    response = await fetchPublicExpress(`/api/v1/replays/${encodeURIComponent(id)}`);
  } catch {
    return 'unavailable';
  }
  if (response.status === 404) return null;
  if (!response.ok) return 'unavailable';
  const payload: unknown = await response.json().catch(() => null);
  return isPayload(payload) ? readReplay(payload) : null;
});

const text = (value: unknown) => (typeof value === 'string' ? value : '');
const count = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : 0);

/** Turns the stored file into a timeline. Exported for tests. */
export function readReplay(payload: Payload): PublicReplay {
  const names = payload.cardNames;
  const meta = payload.cardMeta && typeof payload.cardMeta === 'object' ? payload.cardMeta : {};
  const name = (cardId: string | undefined) => (cardId && names[cardId]) || UNKNOWN;
  const summary = payload.header.summary ?? {};
  const board = Array.isArray(summary.finalBoard) ? summary.finalBoard as Array<Record<string, unknown>> : [];
  const lines = payload.text.split('\n').slice(2).filter(Boolean);
  const turns = payload.kind === 'battlegrounds' ? battlegroundsTurns(lines, name) : constructedTurns(lines, name);
  const headerBoard = board.map(minion => ({
    cardId: text(minion.cardId),
    name: name(text(minion.cardId)),
    attack: count(minion.attack),
    health: count(minion.health),
    golden: minion.golden === true,
    keywords: Array.isArray(minion.keywords) ? minion.keywords.filter((item): item is string => typeof item === 'string') : [],
  }));
  const finalBoard = payload.kind === 'battlegrounds'
    ? mergeFinalBoardWithHpr(headerBoard, extractBgFinalBoardFromHpr(lines), cardId => name(cardId))
      .map(minion => enrichBoardMinion(minion, meta[minion.cardId]))
    : [];
  return {
    id: payload.id,
    kind: payload.kind as PublicReplay['kind'],
    createdAt: payload.createdAt,
    summary: {
      mode: replayModeLabel(summary.mode, summary.gameType), result: replayResultLabel(summary.result), turns: count(summary.turns), placement: count(summary.placement),
      heroName: name(text(summary.heroCardId)), opponentHeroName: summary.opponentHeroCardId ? name(text(summary.opponentHeroCardId)) : '',
      opponentArchetype: text(summary.opponentArchetype),
      finalBoard,
      heroCardId: text(summary.heroCardId), opponentHeroCardId: text(summary.opponentHeroCardId), resultKey: text(summary.result),
      deckCode: text(summary.deckCode),
    },
    turns,
  };
}
