import type { ReactNode } from 'react';
import { ArrowRight, Download, Layers, LogIn, Swords, TrendingUp, UserRound } from 'lucide-react';
import type { CabinetModes } from '../../api/cabinetApi';
import type { CabinetSection } from '../../model/cabinetRoutes';
import { CabinetProvider } from './CabinetContext';
import { CabinetNav } from './CabinetNav';
import { CabinetError, CabinetPageHeader, CabinetSkeleton } from './CabinetParts';
import '../../../../shared/ui/LoadingSurface.css';
import './PlayerCabinet.css';

/** The shell's state before any page body: `checking` while the session or the mode counts load. */
export type CabinetState = { status: 'checking' } | CabinetModes;

const WHAT_APPEARS = [
  { icon: <TrendingUp size={17} />, title: 'Рейтинг и ранги', text: 'По каждой игре, за сезон и за последние 7–90 дней.' },
  { icon: <Layers size={17} />, title: 'Колоды и матчапы', text: 'Винрейт каждой колоды, её тренд и сетка против классов.' },
  { icon: <Swords size={17} />, title: 'Поля сражений и Арена', text: 'Места, рейтинг, герои и забеги с итоговым счётом.' },
];

function WhatAppears() {
  return (
    <ul className="player-cabinet-preview">
      {WHAT_APPEARS.map(item => (
        <li key={item.title}>
          <span aria-hidden="true">{item.icon}</span>
          <strong>{item.title}</strong>
          <span>{item.text}</span>
        </li>
      ))}
    </ul>
  );
}

/** A state of the whole section instead of a page: signed out, switched off, no games yet, failed. */
function StateCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <>
      <CabinetPageHeader eyebrow="Моя статистика" title={title} />
      <div className="player-cabinet-state">{children}</div>
    </>
  );
}

function StateBody({ state, loginHref, onRetry }: { state: Exclude<CabinetState, { status: 'ready' }>; loginHref: string; onRetry: () => void }) {
  switch (state.status) {
    case 'checking':
      return <CabinetSkeleton />;
    case 'signed-out':
      return (
        <StateCard title="Войдите, чтобы увидеть свою статистику">
          <p className="player-cabinet-muted">Здесь собраны ваши игры из приложения Hearthpulse. После входа вы вернётесь на эту страницу.</p>
          <a className="player-cabinet-button" href={loginHref}><LogIn size={16} aria-hidden="true" />Войти</a>
          <WhatAppears />
        </StateCard>
      );
    case 'off':
      return (
        <StateCard title="Статистика пока недоступна">
          <p className="player-cabinet-muted">Раздел временно выключен. Настройки аккаунта и данные приложения остаются в личном кабинете.</p>
          <a className="player-cabinet-link" href="/?login">Открыть аккаунт<ArrowRight size={15} aria-hidden="true" /></a>
        </StateCard>
      );
    default:
      return (
        <StateCard title="Моя статистика">
          <CabinetError message="Не удалось загрузить статистику. Проверьте соединение и повторите." onRetry={onRetry} />
        </StateCard>
      );
  }
}

/**
 * The statistics section `/me/` (docs/specs/player-stats-pages.md): the
 * strip with the account, the section's navigation and the page body. The
 * body renders only once the account and its mode counts are known; before
 * that, and for a signed-out visitor, a switched-off deployment or an account
 * without games, the shell shows that state itself.
 */
export function CabinetLayout({ current, accountName, state, loginHref, onRetry, children }: {
  current: CabinetSection | null;
  accountName: string | null;
  state: CabinetState;
  /** `/?login&returnTo=<this address>`. */
  loginHref: string;
  onRetry: () => void;
  children: ReactNode;
}) {
  const counts = state.status === 'ready' ? state.modes : null;
  const empty = counts !== null && Object.values(counts).every(count => count === 0);
  return (
    <div className="player-cabinet">
      <div className="player-cabinet-strip">
        <p><span className="player-cabinet-strip__title">Моя статистика</span>{accountName ? <span className="player-cabinet-strip__name">{accountName}</span> : null}</p>
        {state.status !== 'signed-out' ? <a href="/?login"><UserRound size={15} aria-hidden="true" />Аккаунт</a> : null}
      </div>
      <div className="player-cabinet-grid">
        <CabinetNav current={current} counts={counts} />
        <div className="player-cabinet-body" aria-busy={state.status === 'checking' || undefined}>
          {state.status !== 'ready' ? <StateBody state={state} loginHref={loginHref} onRetry={onRetry} />
            : empty ? (
              <StateCard title="Пока игр нет">
                <p className="player-cabinet-muted">Поставьте бесплатное приложение Hearthpulse и войдите в нём в этот аккаунт — после первой партии здесь появится:</p>
                <WhatAppears />
                <a className="player-cabinet-button" href="/download/"><Download size={16} aria-hidden="true" />Установить Hearthpulse</a>
              </StateCard>
            ) : <CabinetProvider value={{ modes: state.modes }}>{children}</CabinetProvider>}
        </div>
      </div>
    </div>
  );
}
