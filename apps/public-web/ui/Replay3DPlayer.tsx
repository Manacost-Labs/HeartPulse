'use client';

import { useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { browserHasWebGl, replayFrameFallback, replayPanelHeight, replayPlayerSrc, replayTurnKey, replayTurnSteps } from '@/apps/public-web/lib/replay3dFrame';
import { ReplayNavigation, type Navigation } from './replayNavigation';

let webGl: boolean | undefined;
const noSubscription = () => () => {};
// Asked once per page: a WebGL context is costly, and the answer does not change while the page lives.
const readWebGl = () => (webGl ??= browserHasWebGl(document));
const serverWebGl = () => null;

/** With the static files missing, the server still renders the full text of every turn. */
export function ReplayViewer({ id, enabled, children }: { id: string; enabled: boolean; children: ReactNode }) {
  return enabled ? <Replay3DPlayer key={id} id={id}>{children}</Replay3DPlayer> : children;
}

function Replay3DPlayer({ id, children }: { id: string; children: ReactNode }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const hasWebGl = useSyncExternalStore(noSubscription, readWebGl, serverWebGl);
  const [failed, setFailed] = useState(false);
  const [turns, setTurns] = useState<ReadonlyMap<string, number> | null>(null);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin || !frame.current || event.source !== frame.current.contentWindow) return;
      const height = replayPanelHeight(event.data);
      if (height !== null) {
        frame.current.parentElement?.style.setProperty('--replay-panel', `${height}px`);
        return;
      }
      if (replayFrameFallback(event.data)) {
        setFailed(true);
        return;
      }
      const offsets = replayTurnSteps(event.data);
      if (offsets) setTurns(offsets);
      else if (event.data?.type === 'hearthpulse-replay:state' && event.data.state !== 'ready') setTurns(null);
    };
    window.addEventListener('message', onMessage);
    return () => { window.removeEventListener('message', onMessage); };
  }, []);

  const show = hasWebGl !== false && !failed;
  const navigation = useMemo<Navigation | null>(() => {
    if (!show || !turns) return null;
    const goTo = (step: number) => {
      const player = frame.current;
      if (!player?.contentWindow) return;
      player.contentWindow.postMessage({ type: 'hp-replay-goto', step }, window.location.origin);
      player.focus({ preventScroll: true });
      const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      player.scrollIntoView({ block: 'center', behavior: reduced ? 'instant' : 'smooth' });
    };
    return { turns, goTo };
  }, [show, turns]);
  return (
    <ReplayNavigation.Provider value={navigation}>
      {show && (
        <section className="replay-page__player" aria-label="3D-повтор">
          {hasWebGl && (
            // The local player reads its same-origin API and IndexedDB. An opaque sandbox origin blocks both.
            <iframe
              ref={frame}
              src={replayPlayerSrc(id)}
              title="3D-повтор игры"
              allow="fullscreen"
              referrerPolicy="no-referrer"
            />
          )}
        </section>
      )}
      {children}
    </ReplayNavigation.Provider>
  );
}

export function ReplayTurnButton({ turn, title, side }: { turn: number; title: string; side?: 'friendly' | 'opposing' }) {
  const navigation = useContext(ReplayNavigation);
  const step = navigation?.turns.get(replayTurnKey(turn, side));
  if (!navigation || step === undefined) return null;
  const combat = side ? undefined : navigation.turns.get(replayTurnKey(turn, 'combat'));
  return (
    <div className="replay-page__jumps">
      {combat !== step && (
        <button className="replay-page__jump" type="button" aria-label={`Показать в 3D — ${title}`} onClick={() => navigation.goTo(step)}>
          Показать в 3D
        </button>
      )}
      {combat !== undefined && (
        <button className="replay-page__jump" type="button" aria-label={`Бой в 3D — ход ${turn}`} onClick={() => navigation.goTo(combat)}>
          Бой в 3D
        </button>
      )}
    </div>
  );
}
