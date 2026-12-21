'use client';

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  minionAriaLabel,
  minionFullCardUrl,
  minionThumbUrl,
  type BoardMinionCard,
} from './minionBoardModel';
import { fitMinionCardPreview, type PreviewPlacement } from './minionBoardPreview';
import { MinionTokenVisual } from './MinionTokenVisual';
import './MinionBoardRow.css';

export type MinionBoardSize = 'sm' | 'md' | 'lg';

type MinionBoardRowProps = {
  minions: readonly BoardMinionCard[];
  size?: MinionBoardSize;
  interactive?: boolean;
  label?: string;
  className?: string;
};

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function MinionCardPreview({
  minion,
  anchor,
  previewId,
}: {
  minion: BoardMinionCard;
  anchor: HTMLElement;
  previewId: string;
}) {
  const figureRef = useRef<HTMLElement>(null);
  const [fallback, setFallback] = useState(false);
  const [placement, setPlacement] = useState<PreviewPlacement | null>(null);

  const measure = useCallback(() => {
    const rect = anchor.getBoundingClientRect();
    setPlacement(fitMinionCardPreview(rect, document.documentElement.clientWidth, window.innerHeight));
  }, [anchor]);

  useLayoutEffect(() => {
    measure();
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    return () => {
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
    };
  }, [measure]);

  useLayoutEffect(() => {
    const node = figureRef.current;
    if (!node || !placement || prefersReducedMotion() || typeof node.animate !== 'function') return;
    const animation = node.animate(
      [{ transform: placement.shiftedTransform, opacity: 0 }, { transform: 'none', opacity: 1 }],
      { duration: 230, easing: 'cubic-bezier(0.16, 0.86, 0.26, 1)' },
    );
    return () => animation.cancel();
  }, [minion.cardId, Boolean(placement)]);

  if (!placement || typeof document === 'undefined') return null;

  return createPortal(
    <div className="mino-board__preview-layer">
      <figure
        ref={figureRef}
        id={previewId}
        className="mino-board__preview"
        role="tooltip"
        style={{ width: `${placement.width}px`, left: `${placement.left}px`, top: `${placement.top}px` }}
      >
        <img
          src={fallback ? minionThumbUrl(minion.cardId) : minionFullCardUrl(minion.cardId)}
          alt={minion.name}
          width={512}
          height={714}
          decoding="async"
          onError={() => { if (!fallback) setFallback(true); }}
        />
      </figure>
    </div>,
    document.body,
  );
}

function MinionBoardSlot({
  minion,
  interactive,
  expanded,
  previewId,
  buttonRef,
  onHover,
  onLeave,
  onFocusVisible,
  onBlur,
  onTapToggle,
}: {
  minion: BoardMinionCard;
  interactive: boolean;
  expanded: boolean;
  previewId: string;
  buttonRef: (node: HTMLButtonElement | null) => void;
  onHover: () => void;
  onLeave: () => void;
  onFocusVisible: () => void;
  onBlur: () => void;
  onTapToggle: () => void;
}) {
  const ariaLabel = minionAriaLabel(minion);
  return (
    <li className="mino-board__slot">
      {interactive ? (
        <button
          ref={buttonRef}
          type="button"
          className="mino-board__minion"
          aria-label={ariaLabel}
          aria-expanded={expanded}
          aria-describedby={expanded ? previewId : undefined}
          onPointerEnter={event => { if (event.pointerType !== 'touch') onHover(); }}
          onPointerLeave={onLeave}
          onFocus={event => { if (event.currentTarget.matches(':focus-visible')) onFocusVisible(); }}
          onBlur={onBlur}
          onClick={event => {
            const pointerType = (event.nativeEvent as PointerEvent).pointerType;
            if (pointerType === 'mouse' && event.detail > 0) return;
            onTapToggle();
          }}
        >
          <MinionTokenVisual minion={minion} />
        </button>
      ) : (
        <div className="mino-board__static" role="img" aria-label={ariaLabel}>
          <MinionTokenVisual minion={minion} />
        </div>
      )}
    </li>
  );
}

/**
 * Reusable Mino-style minion lineup for replay pages and player cabinet.
 * Displays oval framed portraits, stat colours and keyword overlays, with full
 * card previews on hover, keyboard Tab focus and mobile tap.
 */
export function MinionBoardRow({
  minions,
  size = 'lg',
  interactive = true,
  label = 'Итоговый стол',
  className = '',
}: MinionBoardRowProps) {
  const previewId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonsRef = useRef<Array<HTMLButtonElement | null>>([]);
  const hoveredRef = useRef<number | null>(null);
  const focusedRef = useRef<number | null>(null);
  const pinnedRef = useRef<number | null>(null);
  const timerRef = useRef<number>(0);
  const [activeIndex, setActiveIndex] = useState<number | null>(null);

  const syncSelection = useCallback((delay = 0) => {
    window.clearTimeout(timerRef.current);
    const apply = () => {
      timerRef.current = 0;
      setActiveIndex(hoveredRef.current ?? focusedRef.current ?? pinnedRef.current);
    };
    if (delay > 0 && !prefersReducedMotion()) {
      timerRef.current = window.setTimeout(apply, delay);
    } else {
      apply();
    }
  }, []);

  const dismiss = useCallback(() => {
    hoveredRef.current = null;
    focusedRef.current = null;
    pinnedRef.current = null;
    syncSelection(0);
  }, [syncSelection]);

  useEffect(() => {
    if (!interactive) return undefined;
    const onPointerDown = (event: PointerEvent) => {
      if (!(event.target instanceof Element) || !rootRef.current?.contains(event.target)) dismiss();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') dismiss();
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(timerRef.current);
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [interactive, dismiss]);

  if (!minions.length) return null;

  const activeMinion = interactive && activeIndex !== null ? minions[activeIndex] ?? null : null;
  const activeAnchor = interactive && activeIndex !== null ? buttonsRef.current[activeIndex] ?? null : null;

  return (
    <div ref={rootRef} className={`mino-board mino-board--${size}${className ? ` ${className}` : ''}`}>
      <ul className="mino-board__lineup" aria-label={label}>
        {minions.map((minion, index) => (
          <MinionBoardSlot
            key={`${minion.cardId}-${index}`}
            minion={minion}
            interactive={interactive}
            expanded={interactive && activeIndex === index}
            previewId={previewId}
            buttonRef={node => { buttonsRef.current[index] = node; }}
            onHover={() => { hoveredRef.current = index; syncSelection(65); }}
            onLeave={() => { if (hoveredRef.current === index) { hoveredRef.current = null; syncSelection(80); } }}
            onFocusVisible={() => { focusedRef.current = index; syncSelection(0); }}
            onBlur={() => { if (focusedRef.current === index) { focusedRef.current = null; syncSelection(0); } }}
            onTapToggle={() => {
              if (pinnedRef.current === index) { dismiss(); return; }
              pinnedRef.current = index;
              syncSelection(0);
            }}
          />
        ))}
      </ul>
      {activeMinion && activeAnchor ? (
        <MinionCardPreview key={`${activeMinion.cardId}-${activeIndex}`} minion={activeMinion} anchor={activeAnchor} previewId={previewId} />
      ) : null}
    </div>
  );
}
