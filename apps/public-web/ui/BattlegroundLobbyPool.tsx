'use client';

import { useEffect, useState } from 'react';
import { LOBBY_TRIBES, type LobbyTribe } from '@/src/features/battlegroundLobby';
import { publicResourceImageUrl } from '@/src/publicResourceUrl';

type PoolMinion = { name: string; path: string; tavernTier: number; group: string | null; cardId: string };
type PoolState = { status: 'loading' } | { status: 'ready'; minions: PoolMinion[] } | { status: 'error' };

const NEUTRAL_GROUPS = new Set(['', 'Общие']);

/** The open listing of the current minions: name, page, tavern tier, type (`group`, Russian, singular) and card id. */
function parsePool(raw: unknown): PoolMinion[] {
  const items = (raw && typeof raw === 'object' && Array.isArray((raw as { items?: unknown }).items)) ? (raw as { items: unknown[] }).items : [];
  return items.flatMap(item => {
    const value = item as Record<string, unknown>;
    const tier = Number(value.tavernTier);
    const cardId = String(value.cardId ?? '');
    const path = String(value.path ?? '');
    if (!value.name || !Number.isInteger(tier) || !/^[A-Za-z0-9_]+$/.test(cardId) || !path.startsWith('/library/')) return [];
    return [{ name: String(value.name), path, tavernTier: tier, group: typeof value.group === 'string' ? value.group : null, cardId }];
  });
}

/**
 * The minions a lobby of the picked types can offer, by tavern tier: those of the picked types and the ones without
 * a type, from the library's open listing (read when this tab is first opened).
 */
export function BattlegroundLobbyPool({ lobby }: { lobby: readonly LobbyTribe[] }) {
  const [state, setState] = useState<PoolState>({ status: 'loading' });
  useEffect(() => {
    let active = true;
    fetch('/api/bg/library/public/listing/minions', { headers: { Accept: 'application/json' } })
      .then(response => response.ok ? response.json() : Promise.reject(new Error(String(response.status))))
      .then(raw => { if (active) setState({ status: 'ready', minions: parsePool(raw) }); }, () => { if (active) setState({ status: 'error' }); });
    return () => { active = false; };
  }, []);

  if (!lobby.length) return <p className="bg-lobby__note">Отметьте типы своего лобби: здесь появятся их существа по уровням таверны.</p>;
  if (state.status === 'loading') return <p className="bg-lobby__note" role="status">Загружаем существ…</p>;
  if (state.status === 'error') return <p className="bg-lobby__note" role="status">Не удалось загрузить существ. Попробуйте позже.</p>;
  const groups = new Set<string>(LOBBY_TRIBES.filter(tribe => lobby.includes(tribe.code)).map(tribe => tribe.group));
  const minions = state.minions.filter(minion => NEUTRAL_GROUPS.has(minion.group ?? '') || (minion.group !== null && groups.has(minion.group)));
  const tiers = [...new Set(minions.map(minion => minion.tavernTier))].sort((left, right) => left - right);
  return <div className="bg-lobby-pool">
    <p className="bg-lobby__note" role="status">{minions.length} существ этих типов и без типа.</p>
    {tiers.map(tier => <section key={tier} aria-labelledby={`bg-lobby-pool-${tier}`}>
      <h3 id={`bg-lobby-pool-${tier}`} className="bg-lobby-pool__tier">
        <img src={`/bg-legacy/assset/tier${tier}-80.webp`} alt="" width={28} height={32} />Таверна {tier}
      </h3>
      <ul className="bg-lobby-pool__grid">
        {minions.filter(minion => minion.tavernTier === tier).map(minion => <li key={minion.cardId}>
          <a href={minion.path}>
            <img src={publicResourceImageUrl(`/api/public-resource/db/uploads/cards/${minion.cardId}.png`, { width: 240 })} alt=""
              width={120} height={166} loading="lazy" decoding="async" />
            <span>{minion.name}</span>
          </a>
        </li>)}
      </ul>
    </section>)}
  </div>;
}
