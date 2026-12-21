'use client';

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  TOKEN_GEOMETRY,
  formatMinionStat,
  minionAriaLabel,
  minionAttackTone,
  minionBottomBadge,
  minionFullCardUrl,
  minionHealthTone,
  minionPortraitUrl,
  minionStatFontSize,
  minionThumbUrl,
  normalizeMinionKeywords,
  type BoardMinionCard,
} from '../../../shared/minionBoard';
import { fitMinionCardPreview, type PreviewPlacement } from './minionBoardPreview';
import {
  FROZEN_SHARDS_PATHS,
  LEGENDARY_CREST_PATHS,
  SILENCED_CROSS_PATHS,
  TRIGGER_BOLT_PATH,
} from './minionBoardSvg';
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

function MinionTokenOverlaySvg({
  golden,
  legendary,
  hasFrozen,
  hasImmune,
  hasUntargetable,
  hasWind,
  hasMegaWind,
  hasSilenced,
  showTrigger,
  attackText,
  healthText,
  attackColor,
  healthColor,
}: {
  golden: boolean;
  legendary: boolean;
  hasFrozen: boolean;
  hasImmune: boolean;
  hasUntargetable: boolean;
  hasWind: boolean;
  hasMegaWind: boolean;
  hasSilenced: boolean;
  showTrigger: boolean;
  attackText: string;
  healthText: string;
  attackColor: string;
  healthColor: string;
}) {
  const { attackCenter, healthCenter, windGust, windStreak } = TOKEN_GEOMETRY;
  return (
    <svg className="mino-board__svg" viewBox="0 0 88 120" aria-hidden="true">
      {hasFrozen ? (
        <g opacity="0.82">
          <ellipse cx="44" cy="62" rx="28.5" ry="38.5" fill="rgba(120, 215, 255, 0.34)" stroke="#aef0ff" strokeWidth="2.4" />
          {FROZEN_SHARDS_PATHS.map((d, i) => (
            <path key={i} d={d} fill="rgba(220, 248, 255, 0.62)" stroke="#7ed8f8" strokeWidth="0.7" />
          ))}
        </g>
      ) : null}
      {legendary ? (
        <g>
          <path d={LEGENDARY_CREST_PATHS.outer} fill={golden ? '#f5cb52' : '#c99b44'} stroke="#2c1709" strokeWidth="1.2" strokeLinejoin="round" />
          <path d={LEGENDARY_CREST_PATHS.highlight} fill={golden ? '#fff0a6' : '#f1d48a'} opacity="0.78" />
        </g>
      ) : null}
      {hasImmune ? (
        <ellipse cx="44" cy="61" rx="33.5" ry="43.5" fill="none" stroke="#c89eff" strokeWidth="3" opacity="0.88" />
      ) : null}
      {hasUntargetable ? (
        <ellipse cx="44" cy="61" rx="31.5" ry="41.5" fill="none" stroke="#5ae2d0" strokeWidth="2.2" strokeDasharray="5 3" opacity="0.85" />
      ) : null}
      {(hasWind || hasMegaWind) ? (
        <g>
          <path d={windGust} fill="none" stroke="#d9e8f5" strokeWidth="3.2" strokeLinejoin="round" opacity="0.35" />
          <path d={windGust} fill="#d9e8f5" stroke="#181210" strokeWidth="0.8" strokeLinejoin="round" opacity="0.82" />
          {hasMegaWind ? (
            <>
              <path d={windStreak} fill="none" stroke="#d9e8f5" strokeWidth="2.8" strokeLinejoin="round" opacity="0.35" />
              <path d={windStreak} fill="#d9e8f5" stroke="#181210" strokeWidth="0.7" strokeLinejoin="round" opacity="0.82" />
            </>
          ) : null}
        </g>
      ) : null}
      {hasSilenced ? (
        <g strokeLinecap="round">
          {SILENCED_CROSS_PATHS.map((d, i) => (
            <path key={`o-${i}`} d={d} fill="none" stroke="#240808" strokeWidth="6.4" opacity="0.85" />
          ))}
          {SILENCED_CROSS_PATHS.map((d, i) => (
            <path key={`f-${i}`} d={d} fill="none" stroke="#e53935" strokeWidth="3.4" />
          ))}
        </g>
      ) : null}
      {showTrigger ? (
        <path d={TRIGGER_BOLT_PATH} fill="#ffd94a" stroke="#2b1705" strokeWidth="1.4" strokeLinejoin="round" />
      ) : null}
      <text
        x={attackCenter.x}
        y={attackCenter.y}
        fontSize={minionStatFontSize(attackText)}
        fill={attackColor}
        textAnchor="middle"
        dominantBaseline="central"
        className="mino-board__stat-text"
      >
        {attackText}
      </text>
      <text
        x={healthCenter.x}
        y={healthCenter.y}
        fontSize={minionStatFontSize(healthText)}
        fill={healthColor}
        textAnchor="middle"
        dominantBaseline="central"
        className="mino-board__stat-text"
      >
        {healthText}
      </text>
    </svg>
  );
}

/** One minion rendered as on the Hearthstone board (88×120 cell, layered bottom-up). */
export function MinionTokenVisual({ minion }: { minion: BoardMinionCard }) {
  const [fallbackPortrait, setFallbackPortrait] = useState(false);
  const golden = minion.golden === true;
  const legendary = minion.legendary === true;
  const keywords = normalizeMinionKeywords(minion.keywords);
  const has = (kw: BoardMinionCard['keywords'] extends readonly (infer K)[] | undefined ? K : never) => keywords.includes(kw);
  const bottomBadge = minionBottomBadge(keywords);
  const attackText = formatMinionStat(minion.attack);
  const healthText = formatMinionStat(minion.health);
  const attackColor = TOKEN_GEOMETRY.statColors[minionAttackTone(minion.attack, minion.baseAttack)];
  const healthColor = TOKEN_GEOMETRY.statColors[minionHealthTone(minion.health, minion.baseHealth, minion.damaged === true)];
  const base = TOKEN_GEOMETRY.assetBase;

  return (
    <span className="mino-board__token" aria-hidden="true">
      {has('TAUNT') ? <img className="mino-board__layer" src={`${base}/taunt.webp`} alt="" decoding="async" /> : null}
      <span className={`mino-board__portrait-mask${golden ? ' mino-board__portrait-mask--golden' : ''}`}>
        <span className="mino-board__portrait-slot">
          <img
            className="mino-board__art"
            src={fallbackPortrait ? minionThumbUrl(minion.cardId) : minionPortraitUrl(minion.cardId)}
            alt=""
            loading="lazy"
            decoding="async"
            onError={() => { if (!fallbackPortrait) setFallbackPortrait(true); }}
          />
        </span>
      </span>
      {has('STEALTH') ? <img className="mino-board__layer" src={`${base}/stealth.webp`} alt="" decoding="async" /> : null}
      <img className="mino-board__layer" src={`${base}/${golden ? 'frame-golden' : 'frame'}.webp`} alt="" decoding="async" />
      {has('REBORN') ? <img className="mino-board__layer" src={`${base}/reborn.webp`} alt="" decoding="async" /> : null}
      {has('DIVINE_SHIELD') ? <img className="mino-board__layer" src={`${base}/divine-shield.webp`} alt="" decoding="async" /> : null}
      {bottomBadge === 'deathrattle' ? (
        <img className="mino-board__badge mino-board__badge--deathrattle" src={`${base}/deathrattle.webp`} alt="" decoding="async" />
      ) : null}
      <img className="mino-board__gem mino-board__gem--attack" src={`${base}/attack.webp`} alt="" decoding="async" />
      <img className="mino-board__gem mino-board__gem--health" src={`${base}/health.webp`} alt="" decoding="async" />
      {bottomBadge === 'poison' ? (
        <img className="mino-board__badge mino-board__badge--poison" src={`${base}/poison.webp`} alt="" decoding="async" />
      ) : null}
      <MinionTokenOverlaySvg
        golden={golden}
        legendary={legendary}
        hasFrozen={has('FROZEN')}
        hasImmune={has('IMMUNE')}
        hasUntargetable={has('UNTARGETABLE')}
        hasWind={has('WINDFURY')}
        hasMegaWind={has('MEGA_WINDFURY')}
        hasSilenced={has('SILENCED')}
        showTrigger={bottomBadge === 'trigger'}
        attackText={attackText}
        healthText={healthText}
        attackColor={attackColor}
        healthColor={healthColor}
      />
    </span>
  );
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
        {minions.map((minion, index) => {
          const ariaLabel = minionAriaLabel(minion);
          const expanded = interactive && activeIndex === index;
          return (
            <li key={`${minion.cardId}-${index}`} className="mino-board__slot">
              {interactive ? (
                <button
                  ref={node => { buttonsRef.current[index] = node; }}
                  type="button"
                  className="mino-board__minion"
                  aria-label={ariaLabel}
                  aria-expanded={expanded}
                  aria-describedby={expanded ? previewId : undefined}
                  onPointerEnter={event => {
                    if (event.pointerType === 'touch') return;
                    hoveredRef.current = index;
                    syncSelection(65);
                  }}
                  onPointerLeave={() => {
                    if (hoveredRef.current !== index) return;
                    hoveredRef.current = null;
                    syncSelection(80);
                  }}
                  onFocus={event => {
                    if (!event.currentTarget.matches(':focus-visible')) return;
                    focusedRef.current = index;
                    syncSelection(0);
                  }}
                  onBlur={() => {
                    if (focusedRef.current === index) {
                      focusedRef.current = null;
                      syncSelection(0);
                    }
                  }}
                  onClick={event => {
                    const pointerType = (event.nativeEvent as PointerEvent).pointerType;
                    if (pointerType === 'mouse' && event.detail > 0) return;
                    if (pinnedRef.current === index) {
                      dismiss();
                      return;
                    }
                    pinnedRef.current = index;
                    syncSelection(0);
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
        })}
      </ul>
      {activeMinion && activeAnchor ? (
        <MinionCardPreview key={`${activeMinion.cardId}-${activeIndex}`} minion={activeMinion} anchor={activeAnchor} previewId={previewId} />
      ) : null}
    </div>
  );
}
