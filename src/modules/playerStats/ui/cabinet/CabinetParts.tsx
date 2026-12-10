import type { ReactNode } from 'react';
import { ArrowRight, RotateCw } from 'lucide-react';
import { LoadingBlock } from '../../../../shared/ui/LoadingSurface';
import { PERIOD_OPTIONS } from '../../model/format';
import type { GlobalMmrFilter, StatsPeriod } from '../../model/stats';

/** The page's only `h1` block, under the shell's strip. */
export function CabinetPageHeader({ eyebrow, title, description, actions }: {
  eyebrow?: string; title: string; description?: ReactNode; actions?: ReactNode;
}) {
  return (
    <header className="player-cabinet-page-head">
      <div>
        {eyebrow ? <p className="player-cabinet-eyebrow">{eyebrow}</p> : null}
        <h1>{title}</h1>
        {description ? <p className="player-cabinet-muted">{description}</p> : null}
      </div>
      {actions ? <div className="player-cabinet-page-head__actions">{actions}</div> : null}
    </header>
  );
}

/** One framed section with the site's three-part head (eyebrow with icon, display title, one line). */
export function CabinetSection({ id, icon, eyebrow, title, description, actions, children }: {
  id: string; icon: ReactNode; eyebrow: string; title: string; description?: ReactNode; actions?: ReactNode; children: ReactNode;
}) {
  return (
    <section className="player-cabinet-section" aria-labelledby={`${id}-title`} id={id}>
      <header className="player-cabinet-section__head">
        <div>
          <p className="player-cabinet-eyebrow">{icon}{eyebrow}</p>
          <h2 id={`${id}-title`}>{title}</h2>
          {description ? <p className="player-cabinet-muted">{description}</p> : null}
        </div>
        {actions ? <div className="player-cabinet-section__actions">{actions}</div> : null}
      </header>
      {children}
    </section>
  );
}

/** A row of pressed/unpressed buttons: the filters' look, for every switch of the section's pages. */
export function CabinetSegmented<T extends string>({ label, value, options, onChange }: {
  label: string; value: T; options: ReadonlyArray<{ value: T; label: string }>; onChange: (value: T) => void;
}) {
  return (
    <div className="player-cabinet-segmented" role="group" aria-label={label}>
      {options.map(option => (
        <button key={option.value} type="button" aria-pressed={option.value === value} onClick={() => onChange(option.value)}>
          {option.label}
        </button>
      ))}
    </div>
  );
}

const DUOS_OPTIONS = [{ value: 'solo', label: 'Соло' }, { value: 'duos', label: 'Дуо' }] as const;
const MMR_OPTIONS: ReadonlyArray<{ value: GlobalMmrFilter; label: string }> = [
  { value: 'TOP_50_PERCENT', label: 'Топ 50%' },
  { value: 'TOP_20_PERCENT', label: 'Топ 20%' },
  { value: 'TOP_5_PERCENT', label: 'Топ 5%' },
  { value: 'TOP_1_PERCENT', label: 'Топ 1%' },
];

/**
 * The shared filter row: the period always, Solo/Duos and the global bracket
 * only when the page passes their handlers. Values come from the address
 * (`useCabinetFilters`), so the row is controlled.
 */
export function CabinetFilters({ period, onPeriod, duos, onDuos, mmr, onMmr }: {
  period: StatsPeriod; onPeriod: (value: StatsPeriod) => void;
  duos?: boolean; onDuos?: (value: boolean) => void;
  mmr?: GlobalMmrFilter; onMmr?: (value: GlobalMmrFilter) => void;
}) {
  return (
    <div className="player-cabinet-filters">
      <CabinetSegmented label="Период" value={period} options={PERIOD_OPTIONS} onChange={onPeriod} />
      {onDuos ? <CabinetSegmented label="Режим Полей сражений" value={duos ? 'duos' : 'solo'} options={DUOS_OPTIONS}
        onChange={value => onDuos(value === 'duos')} /> : null}
      {onMmr && mmr ? <CabinetSegmented label="Сравнение с игроками" value={mmr} options={MMR_OPTIONS} onChange={onMmr} /> : null}
    </div>
  );
}

/** No data for the filters: what happened and the way back to the full view. */
export function CabinetEmpty({ title, text, resetHref }: { title: string; text?: ReactNode; resetHref?: string }) {
  return (
    <div className="player-cabinet-empty">
      <p><strong>{title}</strong></p>
      {text ? <p className="player-cabinet-muted">{text}</p> : null}
      {resetHref ? <a className="player-cabinet-link" href={resetHref}>Сбросить фильтры<ArrowRight size={15} aria-hidden="true" /></a> : null}
    </div>
  );
}

export function CabinetError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="player-cabinet-error" role="alert">
      <p>{message}</p>
      <button type="button" className="player-cabinet-button player-cabinet-button--quiet" onClick={onRetry}>
        <RotateCw size={15} aria-hidden="true" />Повторить
      </button>
    </div>
  );
}

/** A page another release fills: says so and offers the pages that already exist. */
export function CabinetPlaceholder({ title, links }: { title: string; links: ReadonlyArray<{ href: string; label: string }> }) {
  return (
    <>
      <CabinetPageHeader eyebrow="Моя статистика" title={title} />
      <div className="player-cabinet-empty">
        <p><strong>Страница скоро появится</strong></p>
        <p className="player-cabinet-muted">Мы собираем для неё отдельный экран. Пока загляните сюда:</p>
        <ul className="player-cabinet-links">
          {links.map(link => <li key={link.href}><a className="player-cabinet-link" href={link.href}>{link.label}<ArrowRight size={15} aria-hidden="true" /></a></li>)}
        </ul>
      </div>
    </>
  );
}

/** A loading body of a page: keeps the place without inventing content. */
export function CabinetSkeleton({ blocks = 3 }: { blocks?: number }) {
  return (
    <div className="player-cabinet-skeleton" aria-hidden="true">
      {Array.from({ length: blocks }, (_, index) => <LoadingBlock key={index} className="player-cabinet-skeleton__block" />)}
    </div>
  );
}
