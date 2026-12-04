'use client';

import { useEffect, useState } from 'react';
import { LockKeyhole } from 'lucide-react';
import { publicResourceImageUrl } from '@/src/publicResourceUrl';
import { paidAccess, usePublicAccess } from './usePublicAccess';

type Move = { dbfId: number; name: string; image: string | null; avgPlacement: number; change: number };
type Trends = { since: string | null; rising: Move[]; falling: Move[] };
type State = { status: 'loading' } | { status: 'ready'; trends: Trends } | { status: 'error' };

const number = (value: number) => Math.abs(value).toFixed(2).replace('.', ',');

function MoveList({ title, moves, direction }: { title: string; moves: Move[]; direction: 'up' | 'down' }) {
  return <div className="bg-hub-trends__column">
    <h4>{title}</h4>
    {moves.length ? <ol>
      {moves.map(move => <li key={move.dbfId}>
        <a href={`/heroes/${move.dbfId}/`}>
          {move.image && <img src={publicResourceImageUrl(move.image, { width: 64 })} alt="" width={28} height={28} loading="lazy" decoding="async" />}
          <span>{move.name}</span>
          <strong data-direction={direction}>
            <span aria-hidden="true">{direction === 'up' ? '▲' : '▼'}</span>
            <span className="sr-only">{direction === 'up' ? 'лучше на ' : 'хуже на '}</span>{number(move.change)}
          </strong>
        </a>
      </li>)}
    </ol> : <p className="mode-hub__note">Заметных изменений нет.</p>}
  </div>;
}

/** Who of the heroes rose and who fell in the open ranking over the week: the subscriber's view, a lock for the others. */
export function BattlegroundsHubTrends() {
  const access = usePublicAccess();
  const { allowed, pending } = paidAccess(access, 'battlegrounds');
  const [state, setState] = useState<State>({ status: 'loading' });
  useEffect(() => {
    if (!allowed) return;
    let active = true;
    fetch('/api/bg/heroes/trends?mode=solo', { credentials: 'same-origin' })
      .then(response => response.ok ? response.json() as Promise<Trends> : Promise.reject(new Error(String(response.status))))
      .then(trends => { if (active) setState({ status: 'ready', trends }); }, () => { if (active) setState({ status: 'error' }); });
    return () => { active = false; };
  }, [allowed]);

  return <section className="mode-hub__group bg-hub-panel bg-hub-trends" aria-labelledby="bg-hub-trends">
    <header className="bg-hub-panel__head"><h3 id="bg-hub-trends">Растут и падают за неделю</h3></header>
    {allowed ? <>
      {state.status === 'loading' && <p className="mode-hub__note" role="status">Загружаем изменения…</p>}
      {state.status === 'error' && <p className="mode-hub__note" role="status">Не удалось загрузить изменения. Обновите страницу позже.</p>}
      {state.status === 'ready' && (state.trends.since === null
        ? <p className="mode-hub__note">Собираем историю рейтинга: изменения за неделю появятся через несколько дней.</p>
        : <>
            <p className="mode-hub__note">Среднее место в соло, «Топ 50%», с {new Date(`${state.trends.since}T12:00:00Z`).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' })}</p>
            <div className="bg-hub-trends__columns">
              <MoveList title="Растут" moves={state.trends.rising} direction="up" />
              <MoveList title="Падают" moves={state.trends.falling} direction="down" />
            </div>
          </>)}
    </> : <div className="bg-hub-trends__locked" aria-busy={pending}>
      <LockKeyhole aria-hidden="true" />
      <p>Кто из героев поднялся и опустился в рейтинге за 7 дней: по подписке «Алмаз».</p>
      <p className="bg-hub-trends__actions">
        <a href="https://boosty.to/kolodahearthstone" rel="noopener" target="_blank">Оформить подписку</a>
        <a href="/?login">Уже подписаны? Войти</a>
      </p>
    </div>}
  </section>;
}
