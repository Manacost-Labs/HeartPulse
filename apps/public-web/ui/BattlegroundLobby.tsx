'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { battlegroundBuildPath } from '@/src/features/battlegroundBuildPaths';
import { placementBands, type PlacementBand } from '@/src/features/battlegroundPlacementBands';
import {
  LOBBY_SIZE, LOBBY_TRIBES, lobbyBuilds, lobbyFromQuery, lobbyQuery, lobbyTribeIcon, lobbyTribesOf, minimalNeeds, type LobbyTribe,
} from '@/src/features/battlegroundLobby';
import { publicResourceImageUrl } from '@/src/publicResourceUrl';
import { battlegroundBuildTitle } from '@/apps/public-web/lib/publicBattlegroundBuildTitle';
import type { PublicBattlegroundBuilds, PublicBuildRow } from '@/apps/public-web/lib/publicBattlegroundBuildsData';
import { bgBuildAnchor } from '@/src/features/battlegroundTierListItems';
import { BattlegroundLobbyPool } from './BattlegroundLobbyPool';
import '@/src/features/BattlegroundHeroRows.css';
import './BattlegroundsHub.css';
import './BattlegroundLobby.css';

const tribeName = (code: LobbyTribe) => LOBBY_TRIBES.find(tribe => tribe.code === code)?.name ?? code;

function BuildRow({ build, band }: { build: PublicBuildRow; band: PlacementBand | null }) {
  const needs = minimalNeeds(build).map(races => races.map(tribeName).join(' или '));
  return <li>
    <a className="bg-hero-row bg-build-row" href={battlegroundBuildPath(build.key) ?? `/battlegrounds/tier-list/#${bgBuildAnchor(build)}`}>
      <span className="bg-build-row__cards" aria-hidden="true">
        {build.coreCards.slice(0, 3).map(card => card.image && <img key={card.dbfId} src={publicResourceImageUrl(card.image, { width: 96 })}
          alt="" width={32} height={32} loading="lazy" decoding="async" />)}
      </span>
      <span className="bg-hero-row__name">{battlegroundBuildTitle(build.title)}</span>
      <span className="bg-hero-row__facts">{[needs.length ? needs.join(' + ') : 'Без типа', build.difficulty].filter(Boolean).join(' · ')}</span>
      <span className="bg-hero-row__place" data-band={band ?? undefined}>
        <span className="sr-only">Среднее место </span>{build.avgPlacement === null ? '—' : build.avgPlacement.toFixed(2).replace('.', ',')}
      </span>
    </a>
  </li>;
}

function note(picked: number, open: number, total: number): string {
  if (!picked) return 'Все сборки по среднему месту. Отметьте типы своего лобби, чтобы остались доступные.';
  if (picked < LOBBY_SIZE) return `Доступно ${open} из ${total}. Отметьте ещё ${LOBBY_SIZE - picked}: в партии пять типов.`;
  return `Доступно в этом лобби: ${open} из ${total}.`;
}

/**
 * The lobby picker: up to five minion types, kept in the address (`?tribes=`), and the builds a lobby of them
 * allows, best average place first (src/features/battlegroundLobby.ts), or the minions of those types.
 */
export function BattlegroundLobby({ builds }: { builds: PublicBattlegroundBuilds | null }) {
  const [lobby, setLobby] = useState<LobbyTribe[]>([]);
  const [view, setView] = useState<'builds' | 'pool'>('builds');
  const addressRead = useRef(false);
  // The server HTML is the empty lobby: the address is read after hydration, then kept in step with the picks.
  useEffect(() => {
    setLobby(lobbyFromQuery(new URLSearchParams(window.location.search).get('tribes')));
    addressRead.current = true;
  }, []);
  useEffect(() => {
    if (!addressRead.current) return;
    const url = new URL(window.location.href);
    const query = lobbyQuery(lobby);
    if (query) url.searchParams.set('tribes', query); else url.searchParams.delete('tribes');
    if (url.href !== window.location.href) window.history.replaceState(window.history.state, '', url);
  }, [lobby]);

  const rows = useMemo(() => builds?.builds ?? [], [builds]);
  const tribes = useMemo(() => lobbyTribesOf(rows), [rows]);
  const band = useMemo(() => placementBands(rows.map(build => build.avgPlacement)), [rows]);
  const { open, closed } = useMemo(() => lobbyBuilds(rows, new Set(lobby)), [rows, lobby]);
  const toggle = (code: LobbyTribe) => setLobby(current => current.includes(code)
    ? current.filter(item => item !== code) : current.length >= LOBBY_SIZE ? current : [...current, code]);

  if (!rows.length) return <p className="bg-lobby__note" role="status">Сборки временно недоступны. Попробуйте позже.</p>;
  return <div className="bg-lobby">
    <fieldset className="bg-lobby__tribes">
      <legend>Типы существ в лобби <span>{lobby.length} из {LOBBY_SIZE}</span></legend>
      <div className="bg-lobby__chips">
        {tribes.map(code => {
          const picked = lobby.includes(code);
          return <button key={code} type="button" aria-pressed={picked} disabled={!picked && lobby.length >= LOBBY_SIZE}
            onClick={() => toggle(code)}>
            <img src={lobbyTribeIcon(code)} alt="" width={28} height={28} />
            {tribeName(code)}
          </button>;
        })}
        {lobby.length > 0 && <button type="button" className="bg-lobby__reset" onClick={() => setLobby([])}>Сбросить</button>}
      </div>
    </fieldset>
    <div className="bg-lobby__tabs" role="tablist" aria-label="Что показать">
      <button type="button" role="tab" id="bg-lobby-tab-builds" aria-controls="bg-lobby-panel" aria-selected={view === 'builds'}
        onClick={() => setView('builds')}>Сборки</button>
      <button type="button" role="tab" id="bg-lobby-tab-pool" aria-controls="bg-lobby-panel" aria-selected={view === 'pool'}
        onClick={() => setView('pool')}>Пул существ</button>
    </div>
    <section id="bg-lobby-panel" role="tabpanel" aria-labelledby={view === 'builds' ? 'bg-lobby-tab-builds' : 'bg-lobby-tab-pool'}>
      {view === 'builds' ? <>
        <p className="bg-lobby__note" role="status">{note(lobby.length, open.length, rows.length)}</p>
        <ol className="bg-hero-rows bg-lobby__builds">
          {open.map(build => <BuildRow key={build.key} build={build} band={band(build.avgPlacement)} />)}
        </ol>
        {closed.length > 0 && <details className="bg-lobby__closed">
          <summary>Недоступны в этом лобби: {closed.length}</summary>
          <ol className="bg-hero-rows bg-lobby__builds">
            {closed.map(build => <BuildRow key={build.key} build={build} band={null} />)}
          </ol>
        </details>}
        <p className="bg-lobby__source">Сборки и среднее место: Firestone. Сборка доступна, если каждый тип её ключевых существ есть в лобби.</p>
      </> : <BattlegroundLobbyPool lobby={lobby} />}
    </section>
  </div>;
}
