/**
 * The 3D player in `/replay/<id>` (docs/specs/web-replays.md, «3D-плеер»): the hearthpulse-replay page that the
 * server keeps in `/replay-player/`, framed by the replay page. Client-safe: no Node modules.
 */

const REPLAY_ID = /^[0-9A-Za-z]{10}$/;

/** The player page for a shared replay: it reads `/api/v1/replays/<id>` and the pack in `/replay-assets/`. */
export function replayPlayerSrc(id: string): string {
  if (!REPLAY_ID.test(id)) throw new Error(`not a replay id: ${id}`);
  return `/replay-player/app.html?id=${id}&assets=%2Freplay-assets%2F&lang=ru`;
}

/** What the player posts to the page that frames it on every state change (its `tellFrame`). */
const FRAME_MESSAGE = 'hearthpulse-replay:state';

/** Error cards that offer «Повторить» themselves; every other one means the 3D view will not play here. */
const RETRYABLE = new Set(['network', 'webgl-lost']);

/**
 * True when a message from the player frame says the 3D view cannot play (no pack, no WebGL, a file it cannot read):
 * the page then hides the frame and keeps its 2D timeline. Anything that is not the player's message is ignored.
 */
export function replayFrameFallback(data: unknown): boolean {
  if (!data || typeof data !== 'object') return false;
  const message = data as { type?: unknown; state?: unknown; error?: unknown };
  if (message.type !== FRAME_MESSAGE || message.state !== 'error') return false;
  return typeof message.error !== 'string' || !RETRYABLE.has(message.error);
}

/** The controls, Duo strip and notice under the 16:9 board, in CSS pixels. */
export function replayPanelHeight(data: unknown): number | null {
  if (!data || typeof data !== 'object') return null;
  const { type, panelHeight } = data as { type?: unknown; panelHeight?: unknown };
  return type === 'hearthpulse-replay:layout' && typeof panelHeight === 'number'
    && Number.isInteger(panelHeight) && panelHeight >= 48 && panelHeight <= 512 ? panelHeight : null;
}

/** Whether this browser can make a WebGL context; without one the frame is not even loaded. */
export function browserHasWebGl(doc: Pick<Document, 'createElement'>): boolean {
  try {
    const canvas = doc.createElement('canvas');
    // The renderer needs WebGL 2. A discarded probe must not occupy one of a phone's few contexts.
    const context = canvas.getContext('webgl2');
    if (!context) return false;
    context.getExtension('WEBGL_lose_context')?.loseContext();
    return true;
  } catch {
    return false;
  }
}

type TurnSide = 'friendly' | 'opposing' | 'combat';

/** Constructed has two moves with the same displayed turn number. Reconnects can start on either side. */
export function replayTurnKey(turn: number, side?: TurnSide | null): string {
  return `${turn}:${side ?? ''}`;
}

/** The player folds whole blocks into steps. Use its offsets, never raw event numbers or positions in the text. */
export function replayTurnSteps(data: unknown): ReadonlyMap<string, number> | null {
  if (!data || typeof data !== 'object') return null;
  const message = data as { type?: unknown; mode?: unknown; steps?: unknown; turns?: unknown };
  if (message.type !== 'hp-replay-ready' || !Array.isArray(message.turns) || message.turns.length > 1002 ||
    typeof message.steps !== 'number' || !Number.isInteger(message.steps) || message.steps < 1 || message.steps > 100_001) return null;
  const steps = new Map<string, number>();
  for (const entry of message.turns) {
    if (!entry || typeof entry !== 'object') continue;
    const { turn, kind, firstStep, lastStep, combatStep, side } = entry;
    if (kind !== 'turn' && kind !== 'start') continue;
    if (!Number.isInteger(turn) || turn < 0 || turn > 999 || !Number.isInteger(firstStep) || firstStep < 0 || firstStep >= message.steps) continue;
    if (side != null && side !== 'friendly' && side !== 'opposing') continue;
    const key = kind === 'start' ? replayTurnKey(0) : replayTurnKey(turn, side);
    if (steps.has(key)) continue;
    steps.set(key, firstStep);
    if (message.mode === 'battlegrounds' && kind === 'turn' && side == null &&
      Number.isInteger(lastStep) && lastStep < message.steps &&
      Number.isInteger(combatStep) && combatStep >= firstStep && combatStep <= lastStep) {
      steps.set(replayTurnKey(turn, 'combat'), combatStep);
    }
  }
  return steps;
}
