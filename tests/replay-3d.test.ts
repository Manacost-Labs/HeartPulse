import { battlegroundsTurns, constructedTurns } from '../apps/public-web/lib/replayTimeline.ts';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  REPLAY_3D_ROOT,
  replay3dDirs,
  replay3dFilesReady,
} from '../apps/public-web/lib/replay3dFiles.ts';
import { browserHasWebGl, replayFrameFallback, replayPanelHeight, replayPlayerSrc, replayTurnKey, replayTurnSteps } from '../apps/public-web/lib/replay3dFrame.ts';

// The frame address: the player page of this origin, the shared replay by id, the pack in /replay-assets/.
assert.equal(replayPlayerSrc('Ab3dE5gH9k'), '/replay-player/app.html?id=Ab3dE5gH9k&assets=%2Freplay-assets%2F&lang=ru');
for (const id of ['', 'short', 'Ab3dE5gH9k1', 'Ab3dE5gH9/', 'Ab3dE5gH9&', '../app.htm']) {
  assert.throws(() => replayPlayerSrc(id), /not a replay id/, `${id} never reaches the frame address`);
}

assert.equal(replayPanelHeight({ type: 'hearthpulse-replay:layout', panelHeight: 306 }), 306);
assert.equal(replayPanelHeight({ type: 'hp-replay-ready', panelHeight: 306 }), null);
for (const panelHeight of [12, '306', 306.5, 600, Number.NaN, Number.POSITIVE_INFINITY, null]) {
  assert.equal(replayPanelHeight({ type: 'hearthpulse-replay:layout', panelHeight }), null);
}

// The player's state messages: only an error card that cannot retry removes the frame.
const state = (value: string, error?: string) => ({ type: 'hearthpulse-replay:state', state: value, error: error ?? null });
for (const error of ['no-pack', 'pack-version', 'bad-replay', 'no-webgl', 'not-found', 'unsupported', undefined]) {
  assert.equal(replayFrameFallback(state('error', error)), true, `error ${error} falls back to the 2D page`);
}
for (const error of ['network', 'webgl-lost']) {
  assert.equal(replayFrameFallback(state('error', error)), false, `error ${error} keeps its own «Повторить»`);
}
for (const value of ['empty', 'loading', 'ready']) assert.equal(replayFrameFallback(state(value)), false);
for (const other of [null, undefined, 'error', 42, {}, { state: 'error' }, { type: 'other', state: 'error' }]) {
  assert.equal(replayFrameFallback(other), false, 'a message that is not the player\'s is ignored');
}

// The frame owns its offsets. Hidden cleanup, choices and grouped blocks make line numbers unsuitable.
const ready = { type: 'hp-replay-ready', steps: 100, turns: [
  { turn: 1, kind: 'start', firstStep: 0 }, { turn: 1, kind: 'turn', firstStep: 2 },
  { turn: 2, kind: 'turn', firstStep: 16 }, { turn: 2, kind: 'turn', firstStep: 28 },
  { turn: 3, kind: 'turn', firstStep: 100 }, { turn: 3, kind: 'end', firstStep: 99 }, null,
] };
assert.deepEqual([...replayTurnSteps(ready)!], [['0:', 0], ['1:', 2], ['2:', 16]]);
for (const invalid of [{}, null, { ...ready, type: 'hp-replay-step' }, { ...ready, steps: -1 }, { ...ready, turns: 99 }]) {
  assert.equal(replayTurnSteps(invalid), null);
}

// An interrupted fight has a combat start but no result. A missing or invalid offset must not guess a step.
const combat = (n: unknown) => replayTurnSteps({ ...ready, mode: 'battlegrounds', turns: [
  { turn: 1, kind: 'turn', firstStep: 2, combatStep: n, lastStep: 23, side: null },
] });
assert.deepEqual([...combat(9)!], [['1:', 2], ['1:combat', 9]]);
for (const n of [undefined, '9', 1, 24, 100, -1, 2.5]) assert.deepEqual([...combat(n)!], [['1:', 2]]);
assert.deepEqual([...replayTurnSteps({ ...ready, mode: 'constructed', turns: [
  { turn: 1, kind: 'turn', firstStep: 2, combatStep: 9, lastStep: 23, side: 'friendly' },
] })!], [['1:friendly', 2]]);

// The opponent starts. T 1 and T 2 are the same displayed turn with different targets in the frame.
const names = (id?: string) => id || '?';
const moves = constructedTurns([
  'T 1 O 0', 'E 1 O PLAY 1 First MINION', 'P 1 -', 'V O FATIGUE 1',
  'T 2 L 0', 'E 2 L PLAY 1 Second LOCATION LOCATION_ACTION_COOLDOWN=1', 'V 2 LOCATION_ACTION_COOLDOWN 0',
  'E 3 L SECRET 1 Third SPELL SECRET_LOCKED=1 EXHAUSTED=1', 'V 3 SECRET_LOCKED 0', 'V 3 EXHAUSTED 0',
  'V L FATIGUE 2', 'P 2 -',
], names);
const offsets = replayTurnSteps({ ...ready, mode: 'constructed', turns: [
  { turn: 1, kind: 'turn', side: 'opposing', firstStep: 7 }, { turn: 1, kind: 'turn', side: 'friendly', firstStep: 18 },
  { turn: 1, kind: 'turn', side: 'invalid', firstStep: 42 },
] });
assert.deepEqual(moves.map(t => offsets?.get(replayTurnKey(t.turn, t.side))), [7, 18]);
assert.equal(offsets?.size, 2);
const transfers = battlegroundsTurns([
  'T 3 2', 'E 2 L HAND 1 First MINION', 'M PASS 2', 'X 2', 'M RECEIVE 4', 'E 4 L HAND 0 Second MINION',
  'M RECEIVE -', 'M PASS -', 'M RECEIVE 6', 'F 3 8', 'E 6 P PLAY 1 Third MINION',
], names);
assert.deepEqual(transfers[0].steps.map(s => s.text), [
  'передаёт напарнику «First»', 'получает от напарника «Second»', 'получает карту от напарника',
  'передаёт карту напарнику', 'получает карту от напарника',
]);

// Three requires WebGL 2. Release the probe even when the frame will immediately create another context.
let probesReleased = 0;
const canvasWith = (contexts: string[]) => ({
  createElement: () => ({ getContext: (kind: string) => (contexts.includes(kind) ? { getExtension: () => ({ loseContext: () => { probesReleased++; } }) } : null) }),
}) as unknown as Pick<Document, 'createElement'>;
assert.equal(browserHasWebGl(canvasWith(['webgl2'])), true);
assert.equal(probesReleased, 1);
assert.equal(browserHasWebGl(canvasWith(['webgl'])), false);
assert.equal(browserHasWebGl(canvasWith([])), false);
assert.equal(browserHasWebGl({ createElement: () => { throw new Error('no canvas'); } } as unknown as Pick<Document, 'createElement'>), false);

// The folders: the shared defaults, or the variables when set.
assert.deepEqual(replay3dDirs({}), {
  player: join(REPLAY_3D_ROOT, 'replay-player'),
  assets: join(REPLAY_3D_ROOT, 'replay-assets'),
});
assert.deepEqual(replay3dDirs({ REPLAY_PLAYER_DIR: '/p', REPLAY_ASSETS_DIR: '/a' }), { player: '/p', assets: '/a' });

// The page shows the player only when both halves are on the server.
const root = mkdtempSync(join(tmpdir(), 'replay-3d-'));
try {
  const dirs = { player: join(root, 'player'), assets: join(root, 'assets') };
  assert.equal(await replay3dFilesReady(dirs), false, 'nothing synced yet');
  mkdirSync(dirs.player, { recursive: true });
  writeFileSync(join(dirs.player, 'app.html'), '<!doctype html>');
  assert.equal(await replay3dFilesReady(dirs), false, 'the player without a pack');
  mkdirSync(join(dirs.assets, '37.2.2.260747-0a1b2c3d'), { recursive: true });
  writeFileSync(join(dirs.assets, 'current.json'), JSON.stringify({ build: '37.2.2.260747-0a1b2c3d' }));
  assert.equal(await replay3dFilesReady(dirs), false, 'a pointer to a build without its manifest');
  writeFileSync(join(dirs.assets, '37.2.2.260747-0a1b2c3d', 'manifest.json'), '{}');
  assert.equal(await replay3dFilesReady(dirs), true, 'player, pointer and manifest');

  const pointer = join(dirs.assets, 'current.json');
  const currentBuild = JSON.stringify({ build: '37.2.2.260747-0a1b2c3d' });
  writeFileSync(pointer, currentBuild.padEnd(4096));
  assert.equal(await replay3dFilesReady(dirs), true, 'the largest allowed pointer still works');
  writeFileSync(pointer, currentBuild.padEnd(4097));
  assert.equal(await replay3dFilesReady(dirs), false, 'a one-byte overflow cannot be read as a valid prefix');
  if (process.platform !== 'win32') {
    const other = join(root, 'stale.json');
    writeFileSync(other, currentBuild);
    unlinkSync(pointer);
    symlinkSync(other, pointer);
    assert.equal(await replay3dFilesReady(dirs), false, 'the pack pointer must be a regular file, as published');
    unlinkSync(pointer);
  }

  for (const current of ['not json', 'null', '{}', '{"build":7}', '{"build":"../etc"}', '{"build":".hidden"}',
    JSON.stringify({ build: 'b'.repeat(65) }), JSON.stringify({ build: '37.2.2.260747-0a1b2c3d', pad: 'x'.repeat(5000) })]) {
    writeFileSync(join(dirs.assets, 'current.json'), current);
    assert.equal(await replay3dFilesReady(dirs), false, `current.json ${current.slice(0, 40)} is refused`);
  }
  writeFileSync(join(dirs.assets, 'current.json'), JSON.stringify({ build: '37.2.2.260747-0a1b2c3d' }));
  rmSync(join(dirs.player, 'app.html'));
  mkdirSync(join(dirs.player, 'app.html'));
  assert.equal(await replay3dFilesReady(dirs), false, 'app.html must be a file');
} finally {
  rmSync(root, { recursive: true, force: true });
}

console.log('replay 3D page contract passed');
