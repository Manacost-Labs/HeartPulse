import { TableSurface } from '../shared/ui/analytics/TableSurface';
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { LegendaryCard, LegendaryGroup, LegendariesData, LegendarySource } from '../modules/arenaLegendaries/public';
import React, { Suspense, lazy, useState, useEffect, useCallback, useRef, useMemo, memo, useDeferredValue, createContext, useContext } from 'react';
import { createPortal } from 'react-dom';
import '../route-parchment.css';
import './TraditionalModeBanner.css';
import './DeferredRoutes.css';
import { RefreshCw, AlertTriangle, X, Search, Star, LockKeyhole, BookOpen, ThumbsUp, ThumbsDown, ArrowDown, ArrowUp, ChevronDown } from 'lucide-react';
import { usePageScrollLock } from '../hooks/usePageScrollLock';
import { preferredScrollBehavior } from '../shared/ui/scrollBehavior';
import PaywallGate from '../components/PaywallGate';
import { LegendaryPaidStat } from './legendaries/LegendaryPaidStat';
import { useLegendariesLocation } from './legendaries/useLegendariesLocation';
import {
  LEGENDARY_SORT_OPTIONS, formatLegendaryDate, formatLegendaryStat, isPaidSort, legendaryGroupStats, legendarySortValue, paidAvailable,
  type LegendaryPaidKey, type LegendarySortKey,
} from './legendaries/legendaryStats';
import { canAccessAdminWorkspace, type AuthUser } from '../modules/identity/public';
import {
  TIERLIST_SOURCES,
  type CardData,
  type CardLookup,
  type ClassSection,
  type TierCard,
  type TierSection,
  type TierlistData,
  type TierlistSource,
} from '../modules/arenaTierList/public';
import {
  hasSubscriptionEntitlement,
  type SubscriptionEntitlementKey,
  type SubscriptionStatus,
} from '../modules/subscriptions/public';
import TierlistEarlyStatsNotice from './TierlistEarlyStatsNotice';
import { TierListSkeleton } from './TierListSkeleton';
import { LegendariesSkeleton } from './LegendariesSkeleton';
import { AsyncSurfaceState } from './recovery/RecoverableSurface';
import './recovery/RecoverableSurface.css';
import { Breadcrumbs, SectionBanner } from './EditorialRouteChrome';
import { CARD_GRID_IMAGE_SIZES, cardImageSrcSet } from './cardImageSrcSet';
import { arenaCardImageSources, TierListControls, TierBadge, type ManaFilterValue } from '../modules/arenaTierList/public';
import { ArenaClassesPage, ArenaClassesResults, useArenaClasses } from '../modules/arenaClasses/public';

// ─── Types ────────────────────────────────────────────────────────────────────



interface ClassMatchup {
  classAId: string;
  classBId: string;
  winrate: number;
  classA?: string;
  classB?: string;
}

interface ClassMatchupsData {
  matchups: ClassMatchup[];
  updatedAt: string | null;
  source: string;
  warning?: string;
}

type TierlistViewMode = 'gallery' | 'table';

// ─── Class icons (from /public/class_icon/) ───────────────────────────────────

/** Maps tier-list section IDs → icon path */
const CLASS_ICON: Record<string, string> = {
  '__all__':      '/class_icon/ui/all-96.webp',
  'death-knight': '/class_icon/ui/deathknight-96.webp',
  'demon-hunter': '/class_icon/ui/demonhunter-96.webp',
  druid:          '/class_icon/ui/druid-96.webp',
  hunter:         '/class_icon/ui/hunter-96.webp',
  mage:           '/class_icon/ui/mage-96.webp',
  paladin:        '/class_icon/ui/paladin-96.webp',
  priest:         '/class_icon/ui/priest-96.webp',
  rogue:          '/class_icon/ui/rogue-96.webp',
  shaman:         '/class_icon/ui/shaman-96.webp',
  warlock:        '/class_icon/ui/warlock-96.webp',
  warrior:        '/class_icon/ui/warrior-96.webp',
  any:            '/class_icon/neutral.webp',
};

interface ArenaDeckCard {
  cardId: string;
  name: string;
  cost?: number;
  count: number;
  image: string;
  sourceImage?: string;
}

interface ArenaDeckClass {
  name: string;
  icon: string;
}

interface ArenaDeck {
  id: string;
  rank: number;
  classes: ArenaDeckClass[];
  classNames: string;
  wins: number | null;
  losses: number | null;
  score: string | null;
  player: string;
  cardCount: number;
  sourceUrl: string;
  generateUrl: string;
  finalCards: ArenaDeckCard[];
  legendaryCards: ArenaDeckCard[];
  removedCards: ArenaDeckCard[];
  addedCards: ArenaDeckCard[];
}

interface ArenaDecksData {
  decks: ArenaDeck[];
  totalDecks: number | null;
  filteredDecks?: number;
  page?: number;
  pageSize?: number;
  totalPages?: number;
  activeClass?: string;
  classOptions?: ArenaDeckClass[];
  updatedAt: string | null;
  source: string;
  sourceUrl: string;
  warning?: string;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function formatDate(iso: string | null): string {
  if (!iso) return 'нет данных';
  const d = new Date(iso);
  return d.toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function formatPct(value: number | null | undefined, digits = 1): string {
  return typeof value === 'number' && Number.isFinite(value) ? `${value.toFixed(digits).replace('.', ',')}%` : '—';
}

function formatCount(value: number | null | undefined): string {
  return typeof value === 'number' && Number.isFinite(value) ? value.toLocaleString('ru-RU') : '—';
}

function mergeCard(tc: TierCard, lookup: Record<string, CardLookup>): CardData {
  const lu = lookup[tc.cardId] as any ?? {};
  // rarity in lookup (cards_ru.json) overrides DOM-scraped rarity from HearthArena
  const rarity: string = lu.rarity ?? tc.rarity;
  return { ...tc, ...lu, rarity };
}

// ─── Card image helpers ───────────────────────────────────────────────────────

const CARD_IMAGE_PROXY_VERSION = 'card_img_v5_retina';
const CARD_JSON_IMAGE_VERSION = 'card_art_tooltip_v1';
const hsImgUrl = (cardId: string, size: '256x' | '512x' = '256x', locale: 'ruRU' | 'enUS' = 'ruRU') => {
  if (locale === 'ruRU') {
    const variant = size === '512x' ? 'full' : 'thumb';
    return `/api/card-image/${encodeURIComponent(cardId)}/${variant}.webp?v=${CARD_IMAGE_PROXY_VERSION}`;
  }
  return `/api/public-resource/hsjson/v1/render/latest/enUS/${size}/${cardId}.png`;
};
const hsJsonRenderUrl = (cardId: string, size: '256x' | '512x' = '256x', locale: 'ruRU' | 'enUS' = 'ruRU') =>
  `/api/public-resource/hsjson/v1/render/latest/${locale}/${size}/${cardId}.png?v=${CARD_JSON_IMAGE_VERSION}`;
const hsJsonTileUrl = (cardId: string, ext: 'webp' | 'jpg' | 'png' = 'webp') =>
  `/api/public-resource/hsjson/v1/tiles/${cardId}.${ext}?v=${CARD_JSON_IMAGE_VERSION}`;
const hsJsonArtUrl = (cardId: string, size: '256x' | '512x' = '256x', ext: 'webp' | 'jpg' = 'webp') =>
  `/api/public-resource/hsjson/v1/${size}/${cardId}.${ext}?v=${CARD_JSON_IMAGE_VERSION}`;

function uniqueSources(sources: Array<string | null | undefined>): string[] {
  return [...new Set(sources.filter(Boolean) as string[])];
}

const warmedCardImages = new Set<string>();
function preloadImage(url: string | null | undefined): void {
  const source = String(url ?? '').trim();
  if (!source || typeof Image === 'undefined' || warmedCardImages.has(source)) return;
  warmedCardImages.add(source);
  const image = new Image();
  image.decoding = 'async';
  image.onerror = () => warmedCardImages.delete(source);
  image.src = source;
}

function currentAppAssetPath(): string | null {
  if (typeof document === 'undefined') return null;
  const script = Array.from(document.querySelectorAll<HTMLScriptElement>('script[type="module"][src*="/assets/index-"]'))
    .find(el => /\/assets\/index-[^/]+\.js(?:\?|$)/.test(el.src));
  if (!script) return null;
  try {
    return new URL(script.src, window.location.href).pathname;
  } catch {
    return script.getAttribute('src');
  }
}

function appAssetPathFromHtml(html: string): string | null {
  return html.match(/\/assets\/index-[^"']+\.js/)?.[0] ?? null;
}

// ─── Local assets ─────────────────────────────────────────────────────────────
const RARITY_ICON: Record<string, string> = {
  common:    '/assets/common.png',
  rare:      '/assets/rare.png',
  epic:      '/assets/epic.png',
  legendary: '/assets/legendary.png',
};
const MANA_ICON    = '/assets/mana-64.webp';
const ARENA_ICON   = '/assets/arena_icon.webp';

// ─── Fallback data ────────────────────────────────────────────────────────────



// ─── Fullscreen card modal ────────────────────────────────────────────────────

const RARITY_LABEL: Record<string, string> = {
  common: 'Обычная', rare: 'Редкая', epic: 'Эпическая', legendary: 'Легендарная', free: 'Базовая',
};
const TYPE_LABEL: Record<string, string> = {
  minion: 'Существо', spell: 'Заклинание', weapon: 'Оружие', hero: 'Герой', location: 'Локация',
};
const TIERLIST_SOURCE_LABEL: Record<TierlistSource, string> = {
  hsreplay: 'HSReplay',
  heartharena: 'HearthArena',
  firestone: 'Firestone',
};
const LEGENDARY_SOURCE_LABEL: Record<LegendarySource, string> = {
  hsreplay: 'HSReplay',
  firestone: 'Firestone',
};
const SOURCE_LOGO: Record<TierlistSource, string> = {
  hsreplay: '/source-logos/hsreplay-64.webp',
  heartharena: '/source-logos/heartharena-64.webp',
  firestone: '/source-logos/firestone-64.webp',
};

/**
 * Figures of a card only a subscriber gets. The open tier list (`/api/tierlist/public`) carries the
 * winrate and the pick rate; everything here is shown in its place as a lock for a viewer without access.
 */
const PAID_CARD_METRICS: ReadonlySet<string> = new Set([
  'drawnWinrate', 'playedWinrate', 'inDecks', 'avgCopies', 'totalGames', 'arenaScore', 'offerRate',
]);
/** Provided by the open tier list: a paid figure renders as a lock that calls this (the subscription offer). */
const PaidMetricLock = createContext<(() => void) | null>(null);

/** A paid figure for a viewer without access; the class is the closed part the page's JSON-LD names. */
function LockedMetric({ onLocked, label }: { onLocked: (() => void) | null; label: string }) {
  if (!onLocked) {
    return <span className="tierlist-paid-lock paywalled-tierlist"><LockKeyhole size={11} aria-hidden="true" /><span>По подписке</span></span>;
  }
  return <button type="button" className="tierlist-paid-lock paywalled-tierlist" onClick={event => { event.stopPropagation(); onLocked(); }}
    aria-label={`${label}: доступно по подписке`}>
    <LockKeyhole size={11} aria-hidden="true" /><span>По подписке</span>
  </button>;
}

const SourceToggleButton: React.FC<{
  source: TierlistSource;
  label: string;
  active: boolean;
  busy: boolean;
  onClick: () => void;
  allowSwitchWhileBusy?: boolean;
  /** A source a viewer without access cannot open: the press shows the offer instead. */
  locked?: boolean;
}> = ({ source, label, active, busy, onClick, allowSwitchWhileBusy = false, locked = false }) => (
    <button
      type="button"
      onClick={onClick}
      disabled={busy && !active && !allowSwitchWhileBusy}
      title={locked ? `${label} — по подписке` : label}
      aria-pressed={active}
      data-active={active ? 'true' : 'false'}
      data-locked={locked ? 'true' : undefined}
      className={`source-toggle-button${locked ? ' paywalled-tierlist' : ''} min-h-[34px] px-2.5 py-1.5 rounded-lg text-xs font-hs transition-all flex items-center justify-center gap-1.5`}
      style={active ? {
        background: 'linear-gradient(135deg,#5a3000,#3d1e00)',
        color: '#fcd34d',
        boxShadow: '0 2px 6px rgba(0,0,0,0.4)',
      } : {
        color: busy && !allowSwitchWhileBusy ? '#b8a080' : '#6b4c2a',
        cursor: busy && !allowSwitchWhileBusy ? 'wait' : 'pointer',
      }}
    >
      {active && busy && (
        <RefreshCw size={10} style={{ animation: 'spin 0.8s linear infinite' }} />
      )}
      <span
        className="flex items-center justify-center rounded-md overflow-hidden"
        style={{
          width: 22,
          height: 22,
          background: 'rgba(255,255,255,0.14)',
          border: '1px solid rgba(255,255,255,0.16)',
        }}
      >
        {/* Lazy keeps the logo out of React's head preloads, which went ahead of the CSS.
            Phones may still fetch it inside the guest paywall's hidden preview. */}
        <img
          src={SOURCE_LOGO[source]}
          alt=""
          aria-hidden="true"
          className="max-w-full max-h-full object-contain"
          loading="lazy"
          decoding="async"
          draggable={false}
          style={{
            filter: active
              ? 'drop-shadow(0 0 4px rgba(252,211,77,0.35))'
              : 'saturate(0.85) brightness(0.92)',
          }}
        />
      </span>
      <span className="source-toggle-label">{label}</span>
      {locked && <><LockKeyhole size={11} aria-hidden="true" /><span className="sr-only"> — по подписке</span></>}
    </button>
);

const ProgressiveArenaCardImage: React.FC<{
  fullSrc: string;
  previewSrc: string | null;
  alt: string;
  onError: () => void;
}> = ({ fullSrc, previewSrc, alt, onError }) => {
  const [ready, setReady] = useState(false);
  const hasPreview = Boolean(previewSrc && previewSrc !== fullSrc);
  return (
    <>
      <img src={ready || !hasPreview ? fullSrc : previewSrc!} alt={alt}
        onError={() => {
          if (hasPreview && !ready) setReady(true);
          else onError();
        }}
        width={360}
        height={548}
        decoding="async"
        className="card-modal-image"
        draggable={false} />
      {hasPreview && !ready && (
        <img src={fullSrc} alt="" aria-hidden="true" hidden onError={onError}
          onLoad={() => setReady(true)} />
      )}
    </>
  );
};

const CardModal: React.FC<{ card: CardData; tier: string; onClose: () => void }> = ({ card, tier, onClose }) => {
  const [visible, setVisible] = useState(false);
  const [srcIdx, setSrcIdx] = useState(0);
  // Track touch start position to distinguish tap vs scroll
  const touchOrigin = useRef<{ x: number; y: number } | null>(null);

  const modalSources = useMemo(() => arenaCardImageSources(card, [
    card.cardId ? hsImgUrl(card.cardId, '512x') : null,
    card.imageRu,
    card.imageHa,
    card.cardId ? hsImgUrl(card.cardId, '512x', 'enUS') : null,
  ], '512x'), [card]);
  const bigSrc = modalSources[srcIdx] ?? null;
  const previewSrc = arenaCardImageSources(card, [
    card.imageRu,
    card.imageHa,
    card.cardId ? hsImgUrl(card.cardId) : null,
  ])[0] ?? null;
  usePageScrollLock(true);

  useEffect(() => {
    const raf = requestAnimationFrame(() => setVisible(true));
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  const sourceLabel = card.source ? TIERLIST_SOURCE_LABEL[card.source] : 'Manacost';
  const deckWinrate = card.deckWinrate ?? card.winrate;
  const primaryWinrateLabel = card.statsContext === 'legendary' ? 'Винрейт группы' : 'Винрейт колоды';
  const onLocked = useContext(PaidMetricLock);
  const statRows = [
    { key: 'deckWinrate', label: primaryWinrateLabel, value: formatPct(deckWinrate), raw: deckWinrate, type: 'pct' as const },
    { key: 'drawnWinrate', label: 'При взятии', value: formatPct(card.drawnWinrate), raw: card.drawnWinrate, type: 'pct' as const },
    { key: 'playedWinrate', label: 'При розыгрыше', value: formatPct(card.playedWinrate), raw: card.playedWinrate, type: 'pct' as const },
    { key: 'inDecks', label: 'В % заходов', value: formatPct(card.inDecks), raw: card.inDecks, type: 'pct' as const },
    { key: 'avgCopies', label: 'Копий в колоде', value: typeof card.avgCopies === 'number' ? card.avgCopies.toFixed(card.avgCopies % 1 === 0 ? 0 : 1).replace('.', ',') : '—', raw: card.avgCopies, type: 'score' as const },
    { key: 'totalGames', label: 'Партии', value: formatCount(card.totalGames), raw: null, type: 'score' as const },
    { key: 'arenaScore', label: 'ArenaSmith', value: typeof card.arenaScore === 'number' ? card.arenaScore.toFixed(0) : '—', raw: card.arenaScore, type: 'score' as const },
    { key: 'pickRate', label: 'Pick Rate', value: formatPct(card.pickRate), raw: card.pickRate, type: 'pct' as const },
    { key: 'offerRate', label: 'Частота выбора', value: formatPct(card.offerRate), raw: card.offerRate, type: 'pct' as const },
  ].filter(row => row.value !== '—' || (onLocked && PAID_CARD_METRICS.has(row.key)));
  const hasStats = statRows.length > 0;

  // Rendered via portal — completely outside app stacking context
  return createPortal(
    <div
      className={`card-modal-lightbox${visible ? ' is-visible' : ''}`}
      /* Desktop: click backdrop → close */
      onClick={onClose}
      /* Mobile: record touch start, close only if finger barely moved (tap, not scroll) */
      onTouchStart={e => {
        const t = e.touches[0];
        touchOrigin.current = { x: t.clientX, y: t.clientY };
      }}
      onTouchEnd={e => {
        if (!touchOrigin.current) return;
        const t = e.changedTouches[0];
        const moved = Math.hypot(
          t.clientX - touchOrigin.current.x,
          t.clientY - touchOrigin.current.y,
        );
        touchOrigin.current = null;
        if (moved < 12) { e.preventDefault(); onClose(); }
      }}
    >
      {/* Backdrop */}
      <div className="card-modal-backdrop card-modal-backdrop--parchment" />

      {/* Card container — stops propagation so tapping/scrolling card doesn't close modal */}
      <div
        className={`card-modal-shell card-modal-shell--parchment${visible ? ' is-visible' : ''}`}
        onClick={e => e.stopPropagation()}
        onTouchStart={e => e.stopPropagation()}
        onTouchEnd={e => e.stopPropagation()}
      >
        {bigSrc ? (
          <ProgressiveArenaCardImage
            key={bigSrc}
            fullSrc={bigSrc}
            previewSrc={previewSrc}
            alt={card.name}
            onError={() => setSrcIdx(i => i + 1)}
          />
        ) : (
          <div className="card-modal-image-fallback" role="img" aria-label={card.name}>
            <span>{card.name}</span>
          </div>
        )}

        <aside className="card-modal-stats card-modal-stats--parchment" aria-label={`Статистика карты ${card.name}`}>
          <div className="card-modal-header flex items-start justify-between gap-3 border-b border-[#d8b75e]/25 pb-3">
            <div className="min-w-0">
              <p className="card-modal-source text-[11px] font-black uppercase tracking-wide text-[#c4a46a]">{sourceLabel}</p>
              <h2 className="card-modal-title mt-1 font-hs text-xl leading-tight text-[#fcd34d]">{card.name}</h2>
            </div>
            <TierBadge tier={tier} small />
          </div>

          <div className="mt-3 flex flex-wrap gap-2">
            {card.rarity && RARITY_ICON[card.rarity] && (
              <span className="card-modal-chip">
                <img src={RARITY_ICON[card.rarity]} alt="" aria-hidden="true" className="h-5 w-5 object-contain" />
                {RARITY_LABEL[card.rarity] || card.rarity}
              </span>
            )}
            {card.type && (
              <span className="card-modal-chip">{TYPE_LABEL[card.type] || card.type}</span>
            )}
            {card.cost !== undefined && (
              <span className="card-modal-chip card-modal-chip--mana">
                <img src={MANA_ICON} alt="" aria-hidden="true" className="h-5 w-5 object-contain" />
                {card.cost}
              </span>
            )}
          </div>

          {hasStats ? (
            <dl className="mt-4 grid grid-cols-1 gap-2">
              {statRows.map(row => (
                <div key={row.label} className="card-modal-stat-row">
                  <dt className="text-[11px] font-bold uppercase leading-tight text-[#d9c08a]">{row.label}</dt>
                  {onLocked && PAID_CARD_METRICS.has(row.key)
                    ? <dd className="text-right"><LockedMetric onLocked={onLocked} label={row.label} /></dd>
                    : <dd className={`text-right text-sm font-black leading-none ${row.raw === null ? 'text-[#fff3cf]' : metricTone(row.raw, row.type)}`}>{row.value}</dd>}
                </div>
              ))}
            </dl>
          ) : (
            <div className="mt-4 rounded-xl border border-[#c4a46a]/30 bg-[#2c1e16]/70 px-3 py-3 text-sm text-[#d9c08a]">
              Подробная статистика для этой карты пока недоступна.
            </div>
          )}
        </aside>
      </div>

      {/* Close button */}
      <button
        className="card-modal-close card-modal-close--parchment"
        onClick={e => { e.stopPropagation(); onClose(); }}
        aria-label="Закрыть"
      >
        <X size={20} />
      </button>
    </div>,
    document.body,
  );
};

// ─── HSCard ───────────────────────────────────────────────────────────────────

type CardTooltipPosition = {
  left: number;
  top: number;
  placement: 'top' | 'bottom' | 'left' | 'right';
};

const CARD_TOOLTIP_WIDTH = 340;
const CARD_TOOLTIP_ESTIMATED_HEIGHT = 220;

function getCardStatsTooltipPosition(el: HTMLElement): CardTooltipPosition {
  const rect = el.getBoundingClientRect();
  const edge = 12;
  const gap = 12;
  const viewportWidth = window.innerWidth || document.documentElement.clientWidth;
  const viewportHeight = window.innerHeight || document.documentElement.clientHeight;
  const width = Math.min(CARD_TOOLTIP_WIDTH, viewportWidth - edge * 2);
  const height = Math.min(CARD_TOOLTIP_ESTIMATED_HEIGHT, viewportHeight - edge * 2);
  const sideTop = clampNumber(rect.top + rect.height / 2 - height / 2, edge, viewportHeight - height - edge);

  if (rect.right + gap + width <= viewportWidth - edge) {
    return { left: rect.right + gap, top: sideTop, placement: 'right' };
  }

  if (rect.left - gap - width >= edge) {
    return { left: rect.left - gap - width, top: sideTop, placement: 'left' };
  }

  const halfWidth = width / 2;
  const left = Math.min(viewportWidth - halfWidth - edge, Math.max(halfWidth + edge, rect.left + rect.width / 2));
  const hasRoomBelow = rect.bottom + gap + height < viewportHeight - edge;

  return {
    left,
    top: hasRoomBelow ? rect.bottom + gap : rect.top - gap,
    placement: hasRoomBelow ? 'bottom' : 'top',
  };
}

const CardStatsTooltip: React.FC<{ card: CardData; position: CardTooltipPosition }> = ({ card, position }) => {
  const locked = useContext(PaidMetricLock) !== null;
  const rows: Array<[string, string, string]> = [
    ['deckWinrate', 'Винрейт колоды с этой картой', formatPct(card.deckWinrate ?? card.winrate)],
    ['pickRate', 'Взятие', formatPct(card.pickRate)],
    ['playedWinrate', 'Винрейт при разыгрывании', formatPct(card.playedWinrate)],
    ['inDecks', 'В % колод', formatPct(card.inDecks)],
    ['totalGames', 'Всего партий', formatCount(card.totalGames)],
    ['arenaScore', 'ArenaSmith очко', typeof card.arenaScore === 'number' ? card.arenaScore.toFixed(0) : '—'],
    ['offerRate', 'Частота выбора', formatPct(card.offerRate)],
  ];

  return createPortal(
    <div
      className="card-stats-tooltip card-stats-tooltip--parchment pointer-events-none"
      style={{
        position: 'fixed',
        left: position.left,
        top: position.top,
        width: CARD_TOOLTIP_WIDTH,
        maxWidth: 'calc(100vw - 24px)',
        transform: position.placement === 'top'
          ? 'translate(-50%, -100%)'
          : position.placement === 'bottom'
            ? 'translate(-50%, 0)'
            : 'none',
        zIndex: 2147483000,
      }}
    >
      <div className="card-stats-tooltip-header">
        <span className="card-stats-tooltip-title font-hs">{card.name}</span>
        {card.source && <span className="card-stats-tooltip-source">{TIERLIST_SOURCE_LABEL[card.source]}</span>}
      </div>
      <div className="card-stats-tooltip-rows">
        {rows.map(([key, label, value]) => (
          <div key={label} className="card-stats-tooltip-row">
            <span>{label}</span>
            {locked && PAID_CARD_METRICS.has(key) ? <LockedMetric onLocked={null} label={label} /> : <strong>{value}</strong>}
          </div>
        ))}
      </div>
    </div>,
    document.body,
  );
};

type HSCardProps = {
  card: CardData;
  onClick: () => void;
  previewEnabled?: boolean;
  onPreviewStart?: (card: CardData, anchor: HTMLElement) => void;
  onPreviewEnd?: () => void;
  eager?: boolean;
};

export const HSCard: React.FC<HSCardProps> = memo(({ card, onClick, previewEnabled = false, onPreviewStart, onPreviewEnd, eager = false }) => {
  const localImageSrc = card.cardId ? hsImgUrl(card.cardId) : null;
  // Multi-step fallback: responsive Russian proxy first, then source images and English render.
  const sources = useMemo(() => arenaCardImageSources(card, [
    localImageSrc,
    card.imageRu  || null,
    card.imageHa  || null,
    card.cardId   ? hsImgUrl(card.cardId, '256x', 'enUS') : null,
  ]), [card, localImageSrc]);

  const [srcIdx, setSrcIdx] = useState(0);
  const cardRef = useRef<HTMLButtonElement | null>(null);
  const thumbSrc = sources[srcIdx] ?? null;
  // 180–512 px copies: a tier list prints up to ~300 cards, 120–230 CSS px wide (the «Карты» grid's columns).
  const responsiveSrcSet = thumbSrc === localImageSrc && card.cardId ? cardImageSrcSet(hsImgUrl(card.cardId, '512x')) : undefined;
  const handleErr = useCallback(() => setSrcIdx(i => i + 1), []);
  const showPreview = useCallback(() => {
    if (!previewEnabled) return;
    const el = cardRef.current;
    if (!el) return;
    onPreviewStart?.(card, el);
  }, [card, onPreviewStart, previewEnabled]);
  const hidePreview = useCallback(() => onPreviewEnd?.(), [onPreviewEnd]);
  const handleClick = useCallback(() => {
    hidePreview();
    onClick();
  }, [hidePreview, onClick]);

  useEffect(() => setSrcIdx(0), [sources]);
  // Only Blizzard renders draw locations oversized (see DeferredRoutes.css);
  // HearthArena and HearthstoneJSON fallbacks frame them like other cards.
  const blizzardRender = thumbSrc === localImageSrc || thumbSrc === card.imageRu;
  const frame = blizzardRender && card.type?.toLowerCase() === 'location' ? 'location' : undefined;

  if (thumbSrc) {
    return (
      <button
        type="button"
        ref={cardRef}
        className="hs-tier-card"
        data-rarity={String(card.rarity || 'common').toLowerCase()}
        data-card-frame={frame}
        onClick={handleClick}
        onMouseEnter={showPreview}
        onMouseMove={showPreview}
        onMouseLeave={hidePreview}
        onFocus={showPreview}
        onBlur={hidePreview}
        aria-label={`Открыть карту ${card.name}`}
      >
        <div className="hs-tier-card-inner">
          <img src={thumbSrc} srcSet={responsiveSrcSet} sizes={CARD_GRID_IMAGE_SIZES}
            alt={card.name} loading={eager ? 'eager' : 'lazy'} decoding="async" width={230} height={349}
            onError={handleErr} />
        </div>
      </button>
    );
  }

  // Fallback styled card
  const rarityIconSrc = RARITY_ICON[card.rarity] ?? null;
  return (
    <button
      type="button"
      ref={cardRef}
      className="hs-tier-card"
      data-rarity={String(card.rarity || 'common').toLowerCase()}
      onClick={handleClick}
      onMouseEnter={showPreview}
      onMouseMove={showPreview}
      onMouseLeave={hidePreview}
      onFocus={showPreview}
      onBlur={hidePreview}
      aria-label={`Открыть карту ${card.name}`}
    >
      <div className="hs-tier-card-inner hs-tier-card-inner--fallback relative rounded-xl flex flex-col items-center justify-center text-center overflow-hidden border-2 border-[#1a110a] bg-[#2c1e16]">
        <div className="absolute inset-0 bg-gradient-to-b from-black/10 via-black/40 to-black/90" />
        {/* Mana cost */}
        {card.cost !== undefined && (
          <div className="absolute top-1.5 left-1.5 z-20" style={{ width: '22px', height: '22px', position: 'relative' }}>
            <img src={MANA_ICON} alt="мана" className="w-full h-full object-contain" />
            <span className="absolute inset-0 flex items-center justify-center text-white font-bold text-[11px] drop-shadow-[0_1px_2px_rgba(0,0,0,1)]">{card.cost}</span>
          </div>
        )}
        {/* Rarity gem */}
        {rarityIconSrc && (
          <div className="absolute top-[48%] left-1/2 -translate-x-1/2 -translate-y-1/2 z-20">
            <img src={rarityIconSrc} alt={card.rarity} className="w-5 h-5 sm:w-6 sm:h-6 object-contain drop-shadow-[0_2px_4px_rgba(0,0,0,0.8)]" />
          </div>
        )}
        <div className="z-10 mt-auto mb-2 w-[112%] -ml-[6%] bg-gradient-to-b from-[#4a3018] to-[#2c1e16] border-y-2 border-[#a88a45] py-1 px-1">
          <span className="font-hs text-[#fcd34d] text-[11px] sm:text-[11px] leading-tight block text-center truncate">{card.name}</span>
        </div>
      </div>
    </button>
  );
}) as React.FC<HSCardProps>;

// ─── Misc ─────────────────────────────────────────────────────────────────────

const UpdateBadge: React.FC<{ updatedAt: string | null }> =
  ({ updatedAt }) => {
    // Warn when data hasn't been updated in >24 hours
    const isStale = updatedAt
      ? (Date.now() - new Date(updatedAt).getTime()) > 24 * 60 * 60 * 1000
      : false;

    return (
    <div className="flex flex-wrap items-center gap-2">
      {/* Staleness warning */}
      {isStale && (
        <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold"
          style={{
            background: 'linear-gradient(135deg,#7a1e1e,#4a0a0a)',
            border: '1.5px solid #dc2626',
            color: '#fca5a5',
            boxShadow: '0 2px 6px rgba(220,38,38,0.3)',
          }}>
          <AlertTriangle size={11} />
          <span>Данные устарели</span>
        </div>
      )}
      {/* Timestamp pill */}
      <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs"
        style={{
          background: 'linear-gradient(135deg,#3a2210,#2c1e16)',
          border: `1.5px solid ${isStale ? '#dc2626' : '#6b4c2a'}`,
          color: '#e8d5a5',
          boxShadow: '0 2px 6px rgba(0,0,0,0.4)',
        }}>
        <RefreshCw size={11} className="text-[#a88a45]" />
        <span className="font-medium">
          {updatedAt ? formatDate(updatedAt) : 'Загружается…'}
        </span>
      </div>
	    </div>
	  );
};

// ─── Winrates tab ─────────────────────────────────────────────────────────────


type WinratesProps = {
  onNavigate: (tab: string) => void;
  authUser: AuthUser | null;
  subscriptionStatus: SubscriptionStatus | null;
  subscriptionLoading: boolean;
  onRefreshSubscription: () => Promise<SubscriptionStatus | null>;
};

export function Winrates(props: WinratesProps & { onUpdatedAt: (value: string | null) => void }) {
  const allowed = !props.subscriptionLoading && hasSubscriptionEntitlement(props.subscriptionStatus, 'arena');
  const { state, retry } = useArenaClasses(props.authUser?.id, allowed, props.onUpdatedAt);
  return <WinratesView {...props} state={state} onRetry={retry} />;
}

export function WinratesView(props: WinratesProps & {
  state: React.ComponentProps<typeof ArenaClassesResults>['state'];
  onRetry: () => void;
}) {
  const locked = !props.subscriptionLoading && !hasSubscriptionEntitlement(props.subscriptionStatus, 'arena');
  return <ArenaClassesPage onNavigate={props.onNavigate}>
    <PaywallGate active={locked}
      title="Подтвердите подписку Манакоста для доступа к классам"
      authUser={props.authUser} subscriptionStatus={props.subscriptionStatus}
      subscriptionLoading={props.subscriptionLoading} onRefreshSubscription={props.onRefreshSubscription}>
      <ArenaClassesResults state={props.state} onRetry={props.onRetry} />
    </PaywallGate>
  </ArenaClassesPage>;
}

// ─── TierList tab ─────────────────────────────────────────────────────────────

// Kept outside the function — these never change and would be recreated every render
const TIER_LABEL_FULL: Record<string, string> = {
  S: 'Отлично',
  A: 'Хорошо',
  B: 'Выше среднего',
  C: 'Средне',
  D: 'Ниже среднего',
  E: 'Плохо',
  F: 'Ужасно',
  U: 'Без тира',
};

const TIER_DESC_MAP: Record<string, string> = {
  S: 'Авто-пик — доминирующие карты текущего метагейма.',
  A: 'Отличные карты, очень сильны в большинстве ситуаций.',
  B: 'Выше среднего — хороший выбор для стабильной колоды.',
  C: 'Средние карты, полезны при нехватке лучших вариантов.',
  D: 'Ниже среднего — берите только если нет лучших карт.',
  E: 'Плохие карты — последний выбор.',
  F: 'Ужасные карты — никогда не стоит брать.',
  U: 'Карты без Arenasmith Score в текущем срезе HSReplay.',
};

const ALL_CARDS_ID = '__all__';
const INITIAL_TIERLIST_CARDS_MOBILE = 36;
const INITIAL_TIERLIST_CARDS_DESKTOP = 48;
const TIERLIST_CARDS_STEP_MOBILE = 36;
const TIERLIST_CARDS_STEP_DESKTOP = 48;

const TABLE_METRIC_COLUMNS = [
  { key: 'deckWinrate', label: 'Винрейт колоды', hint: 'Winrate of decks including the card.' },
  { key: 'drawnWinrate', label: 'При взятии', hint: 'Winrate when the card was drawn.' },
  { key: 'playedWinrate', label: 'При розыгрыше', hint: 'Winrate when the card was played.' },
  { key: 'inDecks', label: 'В % заходов', hint: 'Percentage of runs/decks including the card.' },
  { key: 'avgCopies', label: 'Копий', hint: 'Average copies in deck.' },
  { key: 'totalGames', label: 'Партий', hint: 'Total games with this card.' },
  { key: 'arenaScore', label: 'ArenaSmith', hint: 'Static card power score.' },
  { key: 'pickRate', label: 'Pick Rate', hint: 'How often the card is picked.' },
  { key: 'offerRate', label: 'Частота выбора', hint: 'How often the card is offered/selected.' },
] as const;

function metricTone(value: number | null | undefined, type: 'pct' | 'score' = 'pct'): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 'text-[#8b6c42]';
  if (type === 'score') {
    if (value >= 80) return 'text-emerald-700';
    if (value >= 50) return 'text-lime-700';
    if (value >= 30) return 'text-amber-700';
    return 'text-orange-700';
  }
  if (value >= 57) return 'text-emerald-700';
  if (value >= 52) return 'text-green-700';
  if (value >= 49) return 'text-amber-700';
  return 'text-orange-700';
}

function tableMetricValue(card: CardData, key: typeof TABLE_METRIC_COLUMNS[number]['key']): string {
  if (key === 'deckWinrate') return formatPct(card.deckWinrate ?? card.winrate);
  if (key === 'totalGames') return formatCount(card.totalGames);
  if (key === 'arenaScore') return typeof card.arenaScore === 'number' ? card.arenaScore.toFixed(0) : '—';
  if (key === 'avgCopies') return typeof card.avgCopies === 'number' ? card.avgCopies.toFixed(card.avgCopies % 1 === 0 ? 0 : 1).replace('.', ',') : '—';
  return formatPct(card[key]);
}

const MOBILE_TABLE_METRIC_KEYS: Array<typeof TABLE_METRIC_COLUMNS[number]['key']> = [
  'deckWinrate',
  'drawnWinrate',
  'playedWinrate',
  'inDecks',
  'avgCopies',
  'totalGames',
  'arenaScore',
  'pickRate',
  'offerRate',
];

/** `serverRendered`: the first render matches the server HTML (false); the effect then reads the viewport. */
function useSmallViewport(serverRendered = false): boolean {
  const [small, setSmall] = useState(() => (
    typeof window !== 'undefined' && !serverRendered
      ? window.matchMedia('(max-width: 639px)').matches
      : false
  ));

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const media = window.matchMedia('(max-width: 639px)');
    const update = () => setSmall(media.matches);
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);

  return small;
}

function useFineHoverPointer(serverRendered = false): boolean {
  const getFineHover = () => {
    if (typeof window === 'undefined') return false;
    const mediaMatches = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
    return mediaMatches || navigator.maxTouchPoints === 0;
  };

  const [fineHover, setFineHover] = useState(() => (
    serverRendered ? false : getFineHover()
  ));

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const media = window.matchMedia('(hover: hover) and (pointer: fine)');
    const update = () => setFineHover(getFineHover());
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);

  return fineHover;
}

type CardRenderTooltipPosition = {
  left: number;
  top: number;
};

const CARD_RENDER_TOOLTIP_WIDTH = 224;
const CARD_RENDER_TOOLTIP_HEIGHT = 336;

function clampNumber(value: number, min: number, max: number): number {
  if (max < min) return min;
  return Math.min(max, Math.max(min, value));
}

function getCardRenderTooltipPosition(el: HTMLElement): CardRenderTooltipPosition {
  const rect = el.getBoundingClientRect();
  const edge = 10;
  const gap = 12;
  const viewportWidth = window.innerWidth || document.documentElement.clientWidth;
  const viewportHeight = window.innerHeight || document.documentElement.clientHeight;
  const width = Math.min(CARD_RENDER_TOOLTIP_WIDTH, viewportWidth - edge * 2);
  const height = Math.min(CARD_RENDER_TOOLTIP_HEIGHT, viewportHeight - edge * 2);
  const centeredTop = clampNumber(rect.top + rect.height / 2 - height / 2, edge, viewportHeight - height - edge);

  if (rect.right + gap + width <= viewportWidth - edge) {
    return { left: rect.right + gap, top: centeredTop };
  }

  if (rect.left - gap - width >= edge) {
    return { left: rect.left - gap - width, top: centeredTop };
  }

  const centeredLeft = clampNumber(rect.left + rect.width / 2 - width / 2, edge, viewportWidth - width - edge);
  const belowTop = rect.bottom + gap;
  const aboveTop = rect.top - gap - height;

  return {
    left: centeredLeft,
    top: belowTop + height <= viewportHeight - edge ? belowTop : clampNumber(aboveTop, edge, viewportHeight - height - edge),
  };
}

const CardRenderTooltip: React.FC<{ card: CardData; position: CardRenderTooltipPosition }> = ({ card, position }) => {
  const sources = useMemo(() => uniqueSources([
    card.cardId ? hsJsonRenderUrl(card.cardId, '256x', 'ruRU') : null,
    card.cardId ? hsImgUrl(card.cardId, '512x') : null,
    card.cardId ? hsJsonRenderUrl(card.cardId, '256x', 'enUS') : null,
    card.imageRu || null,
    card.imageHa || null,
  ]), [card.cardId, card.imageHa, card.imageRu]);
  const [srcIdx, setSrcIdx] = useState(0);
  const src = sources[srcIdx] ?? null;

  useEffect(() => setSrcIdx(0), [card.cardId]);

  if (!src) return null;

  return createPortal(
    <div
      className="pointer-events-none rounded-xl"
      style={{
        position: 'fixed',
        left: position.left,
        top: position.top,
        width: CARD_RENDER_TOOLTIP_WIDTH,
        maxWidth: 'calc(100vw - 20px)',
        zIndex: 2147483000,
        filter: 'drop-shadow(0 18px 38px rgba(0,0,0,0.78))',
      }}
    >
      <img
        src={src}
        alt={card.name}
        width={224}
        height={336}
        decoding="async"
        loading="eager"
        onError={() => setSrcIdx(i => i + 1)}
        className="h-auto w-full rounded-xl"
        style={{
          border: '1px solid rgba(252,211,77,0.35)',
          boxShadow: '0 0 0 1px rgba(0,0,0,0.55)',
        }}
        draggable={false}
      />
    </div>,
    document.body,
  );
};

const HSREPLAY_TILE_RARITIES = new Set(['free', 'common', 'rare', 'epic', 'legendary']);

function normalizeHsReplayTileRarity(rarity?: string): string {
  const normalized = String(rarity || 'common').toLowerCase();
  return HSREPLAY_TILE_RARITIES.has(normalized) ? normalized : 'common';
}

function formatHsReplayTileCost(cost?: number): string {
  if (typeof cost !== 'number' || !Number.isFinite(cost)) return '0';
  return String(Math.max(0, Math.min(10, Math.trunc(cost))));
}

const HSTableCardThumb: React.FC<{
  card: CardData;
  onClick: () => void;
  onPreviewStart: (card: CardData, anchor: HTMLElement) => void;
  onPreviewEnd: () => void;
}> = memo(({ card, onClick, onPreviewStart, onPreviewEnd }) => {
  const sources = useMemo(() => uniqueSources([
    card.cardId ? hsJsonTileUrl(card.cardId) : null,
    card.cardId ? hsJsonTileUrl(card.cardId, 'jpg') : null,
    card.cardId ? hsJsonArtUrl(card.cardId) : null,
    card.imageRu || null,
    card.imageHa || null,
  ]), [card.cardId, card.imageHa, card.imageRu]);
  const [srcIdx, setSrcIdx] = useState(0);
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const src = sources[srcIdx] ?? null;
  const rarity = normalizeHsReplayTileRarity(card.rarity);
  const isLegendary = rarity === 'legendary';
  const showPreview = useCallback(() => {
    const el = buttonRef.current;
    if (!el) return;
    onPreviewStart(card, el);
  }, [card, onPreviewStart]);
  const handleClick = useCallback(() => {
    onPreviewEnd();
    onClick();
  }, [onClick, onPreviewEnd]);

  useEffect(() => setSrcIdx(0), [sources]);

  return (
    <button
      ref={buttonRef}
      type="button"
      onClick={handleClick}
      onMouseEnter={showPreview}
      onMouseMove={showPreview}
      onMouseLeave={onPreviewEnd}
      onFocus={showPreview}
      onBlur={onPreviewEnd}
      className="hsrdv hsrdv-table-card group text-left"
      aria-label={`Открыть карту ${card.name}`}
      title={card.name}
    >
      <div className="hsrdv-card-tile" data-card-id={card.cardId}>
        <div className={`hsrdv-card-gem hsrdv-rarity-${rarity}`}>
          <span className="hsrdv-card-cost">{formatHsReplayTileCost(card.cost)}</span>
        </div>
        <div className={`hsrdv-card-frame ${isLegendary ? 'hsrdv-card-frame--with-count' : 'hsrdv-card-frame--without-count'}`}>
          {src ? (
            <img
              src={src}
              alt=""
              loading="lazy"
              decoding="async"
              onError={() => setSrcIdx(i => i + 1)}
              className="hsrdv-card-art"
            />
          ) : (
            <span className="hsrdv-card-art hsrdv-card-art--fallback">HS</span>
          )}
          {isLegendary && (
            <div className="hsrdv-card-countbox" aria-hidden="true">
              <span className="hsrdv-card-count">★</span>
            </div>
          )}
          <span className="hsrdv-card-fade" aria-hidden="true" />
          <span className="hsrdv-card-name">{card.name}</span>
        </div>
      </div>
    </button>
  );
}) as React.FC<{
  card: CardData;
  onClick: () => void;
  onPreviewStart: (card: CardData, anchor: HTMLElement) => void;
  onPreviewEnd: () => void;
}>;

function HSReplayCardsTable({ tiers, onCardOpen, previewSuppressed = false }: {
  tiers: Array<TierSection & { cards: CardData[] }>;
  onCardOpen: (card: CardData, tier: string) => void;
  previewSuppressed?: boolean;
}) {
  const canHoverPreview = useFineHoverPointer();
  const onLocked = useContext(PaidMetricLock);
  const rows = useMemo(
    () => tiers.flatMap(tier => tier.cards.map(card => ({ tier: tier.tier, card }))),
    [tiers],
  );
  const [preview, setPreview] = useState<{ card: CardData; position: CardRenderTooltipPosition } | null>(null);
  const suppressPreviewRef = useRef(false);
  const hidePreview = useCallback(() => setPreview(null), []);
  const allowPreview = useCallback(() => {
    suppressPreviewRef.current = false;
  }, []);
  const hidePreviewAfterViewportShift = useCallback(() => {
    suppressPreviewRef.current = true;
    setPreview(null);
  }, []);
  const showPreview = useCallback((card: CardData, anchor: HTMLElement) => {
    if (previewSuppressed) return;
    if (!canHoverPreview) return;
    if (suppressPreviewRef.current) return;
    setPreview(current => (
      current?.card.cardId === card.cardId
        ? current
        : { card, position: getCardRenderTooltipPosition(anchor) }
    ));
  }, [canHoverPreview, previewSuppressed]);

  useEffect(() => {
    if (!preview) return;
    window.addEventListener('scroll', hidePreviewAfterViewportShift, true);
    window.addEventListener('resize', hidePreviewAfterViewportShift);
    return () => {
      window.removeEventListener('scroll', hidePreviewAfterViewportShift, true);
      window.removeEventListener('resize', hidePreviewAfterViewportShift);
    };
  }, [preview, hidePreviewAfterViewportShift]);

  useEffect(() => {
    if (!canHoverPreview) setPreview(null);
  }, [canHoverPreview]);

  useEffect(() => {
    if (previewSuppressed) setPreview(null);
  }, [previewSuppressed]);

  if (!rows.length) {
    return (
      <div className="text-center py-14 rounded-2xl"
        style={{ background: 'linear-gradient(135deg,#ede0c0,#e0cc9e)', border: '2px dashed #c4a46a' }}>
        <div className="text-4xl mb-3">🃏</div>
        <p className="text-xl font-hs text-[#8b4513] tracking-wide">Карты не найдены</p>
        <p className="text-[#8b6c42] mt-2 text-sm">Попробуйте изменить фильтры.</p>
      </div>
    );
  }

  return (
    <>
      {!previewSuppressed && preview && <CardRenderTooltip card={preview.card} position={preview.position} />}

      <div
        className="tierlist-table-mobile hsreplay-mobile-table sm:hidden flex flex-col gap-3"
        onMouseMoveCapture={allowPreview}
        onMouseLeave={hidePreview}
      >
        {rows.map(({ tier, card }, idx) => (
          <article
            key={`${tier}-${card.cardId}-${idx}-mobile`}
            className="tierlist-table-card rounded-xl border border-[#c4a46a]/70 bg-[#fff4d4]/85 p-2.5 shadow-[0_8px_22px_rgba(72,43,12,0.14)]"
          >
            <div className="flex items-center gap-2">
              <TierBadge tier={tier} small />
              <div className="min-w-0 flex-1">
                <HSTableCardThumb
                  card={card}
                  onClick={() => onCardOpen(card, tier)}
                  onPreviewStart={showPreview}
                  onPreviewEnd={hidePreview}
                />
              </div>
            </div>

            <dl className="mt-2 grid grid-cols-2 gap-1.5">
              {MOBILE_TABLE_METRIC_KEYS.map(key => {
                const col = TABLE_METRIC_COLUMNS.find(item => item.key === key);
                if (!col) return null;
                const raw = key === 'deckWinrate' ? (card.deckWinrate ?? card.winrate) : card[key];
                const tone = key === 'arenaScore' ? metricTone(raw, 'score') : metricTone(raw, 'pct');
                return (
                  <div key={key} className="rounded-lg border border-[#c4a46a]/35 bg-[#f5e2b8]/70 px-2 py-1">
                    <dt className="text-[11px] font-bold uppercase leading-tight text-[#8b6c42]">{col.label}</dt>
                    {onLocked && PAID_CARD_METRICS.has(key)
                      ? <dd className="mt-0.5"><LockedMetric onLocked={onLocked} label={col.label} /></dd>
                      : <dd className={`mt-0.5 text-sm font-black leading-none ${tone}`}>{tableMetricValue(card, key)}</dd>}
                  </div>
                );
              })}
            </dl>
          </article>
        ))}
      </div>

      <div
        className="tierlist-table-desktop hidden overflow-x-auto rounded-2xl border border-[#c4a46a]/70 bg-[#f5e2b8]/70 shadow-[0_10px_32px_rgba(72,43,12,0.18)] sm:block"
        onMouseMoveCapture={allowPreview}
        onMouseLeave={hidePreview}
        onScroll={hidePreviewAfterViewportShift}
      >
        <TableSurface title="Рейтинг карт"><table className="min-w-[1060px] w-full border-collapse text-[13px]">
        <thead>
          <tr className="bg-gradient-to-r from-[#7a4a16] via-[#5a3000] to-[#7a4a16] text-[#ffe7a8]">
            <th className="sticky left-0 z-20 w-[340px] bg-[#6b3b0b] px-2.5 py-1.5 text-left font-hs text-xs tracking-wide">Карта</th>
            <th className="w-14 px-2 py-1.5 text-center font-hs text-xs tracking-wide">Tier</th>
            {TABLE_METRIC_COLUMNS.map(col => (
              <th key={col.key} className="px-2 py-1.5 text-right text-[11px] font-bold uppercase tracking-wide" title={col.hint}>
                {col.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(({ tier, card }, idx) => (
            <tr
              key={`${tier}-${card.cardId}-${idx}`}
              className="border-b border-[#c4a46a]/30 transition-colors odd:bg-[#fff6df]/80 even:bg-[#f3dfb5]/80 hover:bg-[#fff1c8]"
            >
              <td className="sticky left-0 z-10 bg-inherit px-2.5 py-1">
                <HSTableCardThumb
                  card={card}
                  onClick={() => onCardOpen(card, tier)}
                  onPreviewStart={showPreview}
                  onPreviewEnd={hidePreview}
                />
              </td>
              <td className="px-2 py-1 text-center">
                <TierBadge tier={tier} small />
              </td>
              {TABLE_METRIC_COLUMNS.map(col => {
                const raw = col.key === 'deckWinrate' ? (card.deckWinrate ?? card.winrate) : card[col.key];
                const tone = col.key === 'arenaScore' ? metricTone(raw, 'score') : metricTone(raw, 'pct');
                return (
                  <td key={col.key} className={`px-2 py-1 text-right font-bold ${tone}`}>
                    {onLocked && PAID_CARD_METRICS.has(col.key) ? <LockedMetric onLocked={onLocked} label={col.label} /> : tableMetricValue(card, col.key)}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
        </table></TableSurface>
      </div>
    </>
  );
}

export function TierList({ data, loading, error, companionIds, tierlistSource, onTierlistSourceChange, switchingTierlistSource, onNavigate, authUser, subscriptionStatus, subscriptionLoading, onRefreshSubscription, accessGranted, initialClassId, openLayer = false, serverRendered = false, onPaidOffer, dataLine, fullClassId, classHref, classPage }: {
  data: TierlistData; loading: boolean; error: boolean;
  companionIds: Set<string>;
  tierlistSource: TierlistSource;
  onTierlistSourceChange: (src: TierlistSource) => void;
  switchingTierlistSource: boolean;
  onNavigate: (tab: string) => void;
  authUser: AuthUser | null;
  subscriptionStatus: SubscriptionStatus | null;
  subscriptionLoading: boolean;
  onRefreshSubscription: () => Promise<SubscriptionStatus | null>;
  /** Access decided by the page (e.g. administrators); defaults to the Arena entitlement. */
  accessGranted?: boolean;
  /** The class the page was opened on (`?class=` of the open list); the default is all cards. */
  initialClassId?: string;
  /**
   * `data` is the open tier list of a viewer without access: the same view, the other sources, the
   * rarity and mana filters and the paid figures stay in place as locks that open the subscription offer.
   */
  openLayer?: boolean;
  /** Part of the server HTML: the first render ignores the viewport and the address, effects apply them; the class goes to the address. */
  serverRendered?: boolean;
  /** The page's own subscription offer for the locks of `openLayer`; without it the offer opens inline under the controls. */
  onPaidOffer?: () => void;
  /** The date, sample and source of the shown data, under the source switch. */
  dataLine?: React.ReactNode;
  /** The class of a class page: its cards are shown whole (no «Показать ещё»), so its server HTML holds them all. */
  fullClassId?: string;
  /** Class pages exist: the class choice is a link to `/tierlist/<class>/` (see `TierListControls`). */
  classHref?: (id: string) => string;
  /** A class page names its class in the H1 (not a duplicate of the tier list's) and in the breadcrumbs. */
  classPage?: { title: string; name: string; href: string };
}) {
  const [activeClassId, setActiveClassId] = useState<string>(initialClassId ?? ALL_CARDS_ID);
  const [offer, setOffer] = useState(false);
  const openOffer = useCallback(() => { if (onPaidOffer) onPaidOffer(); else setOffer(true); }, [onPaidOffer]);
  const [searchQuery, setSearchQuery]     = useState('');
  const [selectedRarity, setSelectedRarity] = useState<string>('all');
  const [selectedManaCost, setSelectedManaCost] = useState<ManaFilterValue>('all');
  const [viewMode, setViewMode] = useState<TierlistViewMode>('gallery');
  const [modalCard, setModalCard] = useState<{ card: CardData; tier: string } | null>(null);
  // A lock in the card details or the table: the details close and the offer opens under the controls.
  const offerFromDetails = useCallback(() => { setModalCard(null); openOffer(); }, [openOffer]);
  const offerRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (offer) offerRef.current?.scrollIntoView({ block: 'nearest', behavior: preferredScrollBehavior() });
  }, [offer]);
  const isSmallViewport = useSmallViewport(serverRendered);
  const canHoverPreview = useFineHoverPointer(serverRendered);
  const [galleryPreview, setGalleryPreview] = useState<{ card: CardData; position: CardTooltipPosition } | null>(null);
  const deferredSearchQuery = useDeferredValue(searchQuery);
  const normalizedSearchQuery = useMemo(
    () => deferredSearchQuery.trim().toLowerCase(),
    [deferredSearchQuery],
  );
  // A server-rendered list keeps the server's first page on a phone too: shrinking it after hydration would move the page.
  const cardPageSize = fullClassId !== undefined && activeClassId === fullClassId ? Number.POSITIVE_INFINITY
    : isSmallViewport && !serverRendered ? INITIAL_TIERLIST_CARDS_MOBILE : INITIAL_TIERLIST_CARDS_DESKTOP;
  const cardPageStep = isSmallViewport ? TIERLIST_CARDS_STEP_MOBILE : TIERLIST_CARDS_STEP_DESKTOP;
  const [visibleCardLimit, setVisibleCardLimit] = useState(() => cardPageSize);

  const sections = data.sections;
  const cards    = data.cards;

  // The class a visitor chose before signing in comes back in the address (`?class=mage`); a server-rendered list
  // reads it after hydration and applies it once the data has that class (the protected data may come later),
  // unless the visitor has chosen a class meanwhile.
  const addressClass = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    // A class page is its class: an address `?class=` does not switch it.
    if (!serverRendered || fullClassId !== undefined) return;
    if (addressClass.current === undefined) addressClass.current = new URLSearchParams(window.location.search).get('class');
    const id = addressClass.current;
    if (id && sections.some(section => section.id === id)) {
      addressClass.current = null;
      setActiveClassId(id);
    }
  }, [serverRendered, sections, fullClassId]);
  // The details of a card opened on the open data would keep its figures (and miss the paid ones) after the switch.
  useEffect(() => setModalCard(null), [openLayer]);

  // Virtual "all cards" section — best tier per unique cardId across all sections
  const allCardsSection = useMemo<ClassSection>(() => {
    const TIER_RANK: Record<string, number> = { S:6, A:5, B:4, C:3, D:2, E:1, F:0, U:-1 };
    const best = new Map<string, { card: TierCard; tier: string }>();
    const shouldHideCompanions = tierlistSource !== 'hsreplay';
    for (const sec of sections) {
      for (const tierGroup of sec.tiers) {
        for (const card of tierGroup.cards) {
          if (shouldHideCompanions && companionIds.has(card.cardId)) continue;
          const prev = best.get(card.cardId);
          if (!prev || (TIER_RANK[tierGroup.tier] ?? 0) > (TIER_RANK[prev.tier] ?? 0)) {
            best.set(card.cardId, { card, tier: tierGroup.tier });
          }
        }
      }
    }
    // Group deduplicated cards by tier
    const tierMap = new Map<string, TierCard[]>();
    for (const { card, tier } of best.values()) {
      if (!tierMap.has(tier)) tierMap.set(tier, []);
      tierMap.get(tier)!.push(card);
    }
    const tierOrder = ['S','A','B','C','D','E','F','U'];
    return {
      id: ALL_CARDS_ID, name: 'Все карты', color: '#5a3000',
      textDark: false,
      totalCards: best.size,
      tiers: tierOrder
        .filter(t => tierMap.has(t))
        .map(t => ({
          tier: t, label: TIER_LABEL_FULL[t] ?? t,
          description: TIER_DESC_MAP[t] ?? '',
          cards: tierMap.get(t)!,
        })),
    };
  }, [sections, companionIds, tierlistSource]);

  // Find active section (virtual "all" or real class)
  const activeSection = activeClassId === ALL_CARDS_ID
    ? allCardsSection
    : (sections.find(s => s.id === activeClassId) ?? sections[0]);

  // When class changes, reset filters
  const handleClassChange = (id: string) => {
    addressClass.current = null;
    setActiveClassId(id);
    // The chosen class stays in the address (`?class=mage`): an offer's sign-in returns to it.
    if (serverRendered) {
      const params = new URLSearchParams(window.location.search);
      if (id === ALL_CARDS_ID) params.delete('class'); else params.set('class', id);
      // `params.size` is missing before Safari 17: the string decides whether there is a query.
      const query = params.toString();
      window.history.replaceState(window.history.state, '', `${window.location.pathname}${query ? `?${query}` : ''}${window.location.hash}`);
    }
    setSearchQuery('');
    setSelectedRarity('all');
    setSelectedManaCost('all');
  };

  const isNeutralTab    = activeClassId === 'any';
  const isAllCardsTab   = activeClassId === ALL_CARDS_ID;
  const canUseTableView = tierlistSource === 'hsreplay';
  const hideGalleryPreview = useCallback(() => setGalleryPreview(null), []);
  const showGalleryPreview = useCallback((card: CardData, anchor: HTMLElement) => {
    if (!canHoverPreview) return;
    setGalleryPreview(current => (
      current?.card.cardId === card.cardId
        ? current
        : { card, position: getCardStatsTooltipPosition(anchor) }
    ));
  }, [canHoverPreview]);

  useEffect(() => {
    if (!canUseTableView && viewMode === 'table') setViewMode('gallery');
  }, [canUseTableView, viewMode]);

  useEffect(() => {
    if (!galleryPreview) return;
    window.addEventListener('scroll', hideGalleryPreview, true);
    window.addEventListener('resize', hideGalleryPreview);
    return () => {
      window.removeEventListener('scroll', hideGalleryPreview, true);
      window.removeEventListener('resize', hideGalleryPreview);
    };
  }, [galleryPreview, hideGalleryPreview]);

  useEffect(() => {
    if (!canHoverPreview) setGalleryPreview(null);
  }, [canHoverPreview]);

  useEffect(() => {
    if (modalCard) setGalleryPreview(null);
  }, [modalCard]);

  useEffect(() => {
    setGalleryPreview(null);
  }, [viewMode, tierlistSource, activeClassId, selectedRarity, selectedManaCost, normalizedSearchQuery]);

  useEffect(() => {
    setVisibleCardLimit(cardPageSize);
  }, [cardPageSize, activeClassId, selectedRarity, selectedManaCost, normalizedSearchQuery, tierlistSource, viewMode]);

  const filteredTiers = useMemo(() =>
    (activeSection?.tiers ?? []).map(t => ({
      ...t,
      cards: t.cards
        .map(tc => mergeCard(tc, cards))
        .filter(c => {
          const matchSearch = !normalizedSearchQuery || c.name.toLowerCase().includes(normalizedSearchQuery);
          const matchRarity = selectedRarity === 'all' || c.rarity === selectedRarity;
          const matchMana = selectedManaCost === 'all'
            || (typeof c.cost === 'number' && (selectedManaCost === 10 ? c.cost >= 10 : c.cost === selectedManaCost));
          const matchClass  = isNeutralTab ? true : isAllCardsTab ? true : c.classKey !== 'any';
          const isLegendaryCompanion = tierlistSource !== 'hsreplay' && c.rarity === 'legendary' && companionIds.has(c.cardId);
          return matchSearch && matchRarity && matchMana && matchClass && !isLegendaryCompanion;
        })
    })).filter(t => t.cards.length > 0),
  [activeSection, normalizedSearchQuery, selectedRarity, selectedManaCost, isNeutralTab, isAllCardsTab, companionIds, cards, tierlistSource]);

  const totalFilteredCards = useMemo(
    () => filteredTiers.reduce((sum, tier) => sum + tier.cards.length, 0),
    [filteredTiers],
  );

  const visibleTiers = useMemo(() => {
    let remaining = visibleCardLimit;
    return filteredTiers
      .map(tier => {
        const visibleCards = remaining > 0 ? tier.cards.slice(0, remaining) : [];
        remaining -= visibleCards.length;
        return {
          ...tier,
          cards: visibleCards,
          totalCardsInTier: tier.cards.length,
        };
      })
      .filter(tier => tier.cards.length > 0);
  }, [filteredTiers, visibleCardLimit]);

  const visibleCardCount = useMemo(
    () => visibleTiers.reduce((sum, tier) => sum + tier.cards.length, 0),
    [visibleTiers],
  );
  const hiddenCardCount = Math.max(0, totalFilteredCards - visibleCardCount);
  const paywallActive = !openLayer && !subscriptionLoading
    && !(accessGranted ?? hasSubscriptionEntitlement(subscriptionStatus, 'arena'));

  return (
    <div className="arena-tierlist-page">
      <SectionBanner title={classPage?.title ?? 'Тир-лист карт Арены Hearthstone'} subtitle="Оценки карт для каждого класса — текущий патч" />
      <Breadcrumbs items={[
        { name: 'Главная', href: '/', onClick: () => onNavigate('home') },
        { name: 'Тир-лист', href: '/tierlist/' },
        ...(classPage ? [{ name: classPage.name, href: classPage.href }] : []),
      ]} />
      <PaywallGate
        active={paywallActive}
        title="Подтвердите подписку Манакоста для доступа к тир-листу"
        headingLevel="h2"
        authUser={authUser}
        subscriptionStatus={subscriptionStatus}
        subscriptionLoading={subscriptionLoading}
        onRefreshSubscription={onRefreshSubscription}
      >
      <PaidMetricLock.Provider value={openLayer ? offerFromDetails : null}>
      {/* Source selection */}
      <div
        className="tierlist-source-row flex items-center justify-between mb-4 -mt-2 flex-wrap gap-2"
        data-tour-id="arena-tier-source"
      >
        {/* Source switcher */}
        <div className="tierlist-source-toggle flex items-center gap-1 p-1 rounded-xl"
          style={{ background: 'linear-gradient(135deg,#e8d5a0,#d4b87a)', border: '1.5px solid #b8904a' }}>
          {TIERLIST_SOURCES.map(src => {
            const active = tierlistSource === src;
            const locked = openLayer && src !== 'hsreplay';
            return (
              <SourceToggleButton
                key={src}
                source={src}
                label={TIERLIST_SOURCE_LABEL[src]}
                active={active}
                busy={switchingTierlistSource}
                allowSwitchWhileBusy
                locked={locked}
                onClick={() => { if (locked) openOffer(); else if (!active) onTierlistSourceChange(src); }}
              />
            );
          })}
        </div>
      </div>

      {dataLine}

      {!loading && <TierlistEarlyStatsNotice provisional={data.provisional} />}

      {error && (
        <div className="flex items-center gap-2 text-[#8b6c42] text-xs mb-4 opacity-70">
          <AlertTriangle size={13} /><span>Сервер недоступен — показаны кэшированные данные</span>
        </div>
      )}

      {/* External dataset warning */}
      {data.warning && !loading && (
        <div className="flex items-center gap-3 mb-5 px-4 py-3 rounded-2xl"
          style={{ background: 'linear-gradient(135deg,#1a2a3a,#0f1e2d)', border: '1.5px solid rgba(96,165,250,0.35)' }}>
          <AlertTriangle size={15} style={{ color: '#93c5fd', flexShrink: 0 }} />
          <span style={{ color: '#bfdbfe', fontSize: '13px' }}>
            Внешний источник временно недоступен — показан последний сохраненный срез
          </span>
        </div>
      )}

      {loading ? (
        <TierListSkeleton canUseTable={canUseTableView} />
      ) : (
        <>
          <TierListControls
            sections={sections} activeClassId={activeClassId} onClassChange={handleClassChange}
            search={searchQuery} onSearchChange={setSearchQuery}
            rarity={selectedRarity} onRarityChange={setSelectedRarity}
            mana={selectedManaCost} onManaChange={setSelectedManaCost}
            view={viewMode} onViewChange={setViewMode} canUseTable={canUseTableView}
            onReset={() => { setSearchQuery(''); setSelectedRarity('all'); setSelectedManaCost('all'); }}
            onLockedFilter={openLayer ? openOffer : undefined} classHref={classHref}
          />
          {openLayer && offer && (
            <div className="tierlist-offer mb-6" ref={offerRef}>
              <PaywallGate active presentation="inline" headingLevel="h2"
                title="Оценка ArenaSmith, винрейт при взятии и розыгрыше, фильтры и другие источники — по подписке"
                authUser={authUser} subscriptionStatus={subscriptionStatus}
                subscriptionLoading={subscriptionLoading} onRefreshSubscription={onRefreshSubscription} />
            </div>
          )}

          {/* Tiers */}
          {canUseTableView && viewMode === 'table' ? (
            <HSReplayCardsTable
              tiers={visibleTiers}
              onCardOpen={(card, tier) => setModalCard({ card, tier })}
              previewSuppressed={Boolean(modalCard)}
            />
          ) : (
          <div className="tierlist-groups space-y-10">
            {visibleTiers.length > 0 ? visibleTiers.map((tierGroup, tierIdx) => {
              return (
              <div key={tierGroup.tier} className="tierlist-group anim-fade-up"
                style={{
                  animationDelay: `calc(var(--motion-stagger) * ${tierIdx})`,
                }}>
                {/* Tier header */}
                <div className="tierlist-group-heading flex items-center gap-4 mb-5">
                  <TierBadge tier={tierGroup.tier} />
                  <div className="flex-grow">
                    <div className="flex items-baseline gap-2">
                      <h3 className="text-xl md:text-2xl font-hs text-[#3d2208] tracking-wide">{TIER_LABEL_FULL[tierGroup.tier] ?? tierGroup.label}</h3>
                    </div>
                  </div>
                </div>

                {/* Cards grid — cards are already merged in filteredTiers useMemo */}
                <div className="tierlist-card-grid">
                  {tierGroup.cards.map((card, idx) => (
                    <div
                      key={`${card.cardId}-${idx}`}
                      className="anim-scale-in"
                      data-tour-id={tierIdx === 0 && idx === 0 ? 'arena-tier-results' : undefined}
                      // Cap animation delay: past 20 cards the stagger is imperceptible, and no style keeps their HTML short.
                      style={idx < 20 ? { animationDelay: `calc(var(--motion-stagger) * ${tierIdx + idx / 4})` } : undefined}
                    >
                      <HSCard
                        card={card}
                        eager={tierIdx === 0 && idx < 6}
                        onClick={() => setModalCard({ card, tier: tierGroup.tier })}
                        previewEnabled={canHoverPreview && viewMode === 'gallery'}
                        onPreviewStart={showGalleryPreview}
                        onPreviewEnd={hideGalleryPreview}
                      />
                    </div>
                  ))}
                </div>
              </div>
              );
            }) : (
              <div className="text-center py-14 rounded-2xl"
                style={{ background: 'linear-gradient(135deg,#ede0c0,#e0cc9e)', border: '2px dashed #c4a46a' }}>
                <div className="text-4xl mb-3">🃏</div>
                <p className="text-xl font-hs text-[#8b4513] tracking-wide">Карты не найдены</p>
                <p className="text-[#8b6c42] mt-2 text-sm">Попробуйте изменить фильтры.</p>
              </div>
            )}
          </div>
          )}

          {hiddenCardCount > 0 && (
            <div className="tierlist-load-more mt-6 flex flex-col items-center gap-2">
              <button
                type="button"
                onClick={() => setVisibleCardLimit(limit => limit + cardPageStep)}
                className="rounded-xl px-5 py-2.5 font-hs text-sm transition-all"
                style={{
                  background: 'linear-gradient(135deg,#5a3000,#3d1e00)',
                  color: '#fcd34d',
                  border: '1.5px solid #b8904a',
                  boxShadow: '0 4px 12px rgba(0,0,0,0.28)',
                }}
              >
                Показать ещё {Math.min(cardPageStep, hiddenCardCount)}
              </button>
              <span className="text-xs text-[#8b6c42]">
                Показано {visibleCardCount} из {totalFilteredCards}
              </span>
            </div>
          )}
        </>
      )}

      {!modalCard && galleryPreview && <CardStatsTooltip card={galleryPreview.card} position={galleryPreview.position} />}

      {modalCard && (
        <CardModal card={modalCard.card} tier={modalCard.tier} onClose={() => setModalCard(null)} />
      )}

      </PaidMetricLock.Provider>
      </PaywallGate>
    </div>
  );
}

// ─── Legendaries tab ──────────────────────────────────────────────────────────

function winRateBadgeColor(wr: number | null | undefined): string {
  if (!wr) return '#6b7280';
  if (wr >= 60) return '#166534';
  if (wr >= 50) return '#2563eb';
  return '#991b1b';
}

const LegendaryCardThumb: React.FC<{
  card: LegendaryCard;
  size: 'lg' | 'sm';
  onClick: () => void;
}> = memo(({ card, size, onClick }) => {
  // Fallback chain: Russian render first, then source image, then English as last resort.
  const sources = uniqueSources([
    card.imageRu || null,
    card.imageHa || null,
    card.cardId  ? hsImgUrl(card.cardId) : null,
    card.cardId  ? hsImgUrl(card.cardId, '256x', 'enUS') : null,
  ]);

  const [srcIdx, setSrcIdx] = useState(0);
  const src = sources[srcIdx] ?? null;
  const fullSrc = card.cardId ? hsImgUrl(card.cardId, '512x') : (card.imageRu || card.imageHa || null);
  const wClass = size === 'lg' ? 'w-36' : 'w-20';

  if (src) {
    return (
      <button
        type="button"
        className={`legendary-card-button ${wClass} flex-shrink-0 cursor-pointer group appearance-none border-0 bg-transparent p-0 text-left`}
        onClick={onClick}
        onPointerEnter={() => preloadImage(fullSrc)}
        onPointerDown={() => preloadImage(fullSrc)}
        onFocus={() => preloadImage(fullSrc)}
        title={card.name}
        aria-label={`Открыть карту ${card.name}`}
      >
        <div className="legendary-card-thumb transition-transform duration-(--motion-base) group-hover:scale-110">
          <img
            src={src}
            // The drawn width, 1.1× on hover: 144 CSS px (96 on a phone) for the group's card, 80 for the others.
            srcSet={cardImageSrcSet(src)}
            sizes={size === 'lg' ? '(max-width: 639px) 106px, 159px' : '88px'}
            alt={card.name}
            loading="lazy"
            decoding="async"
            width={size === 'lg' ? 180 : 120}
            height={size === 'lg' ? 274 : 183}
            onError={() => setSrcIdx(i => i + 1)}
            className="w-full h-auto"
          />
        </div>
      </button>
    );
  }

  return (
    <button
      type="button"
      className={`legendary-card-button ${wClass} flex-shrink-0 cursor-pointer appearance-none rounded-xl bg-[#2c1e16] border-2 border-[#a88a45] flex items-center justify-center p-2 text-center`}
      style={{ minHeight: size === 'lg' ? '120px' : '72px' }}
      onClick={onClick}
      title={card.name}
      aria-label={`Открыть карту ${card.name}`}
    >
      <span className="font-hs text-[#fcd34d] text-[11px] leading-tight">{card.name}</span>
    </button>
  );
}) as React.FC<{ card: LegendaryCard; size: 'lg' | 'sm'; onClick: () => void }>;

// HSReplay-style class tabs: picking a class shows class cards + neutrals.
const LEGEND_CLASSES: Array<{ id: string; name: string; color: string }> = [
  { id: 'all',           name: 'Все',               color: '#4a4a4a' },
  { id: 'death-knight',  name: 'Рыцарь смерти',     color: '#1f252d' },
  { id: 'demon-hunter',  name: 'Охотник на демонов', color: '#224722' },
  { id: 'druid',         name: 'Друид',              color: '#704a16' },
  { id: 'hunter',        name: 'Охотник',            color: '#1d5921' },
  { id: 'mage',          name: 'Маг',                color: '#2b5c85' },
  { id: 'paladin',       name: 'Паладин',            color: '#a88a45' },
  { id: 'priest',        name: 'Жрец',               color: '#888888' },
  { id: 'rogue',         name: 'Разбойник',          color: '#333333' },
  { id: 'shaman',        name: 'Шаман',              color: '#2a2e6b' },
  { id: 'warlock',       name: 'Чернокнижник',       color: '#5c265c' },
  { id: 'warrior',       name: 'Воин',               color: '#7a1e1e' },
];

/** The page address that keeps the chosen class and group (the same query the page writes). */
const legendariesAddress = (activeClass: string, groupId: string | null) => {
  const query = new URLSearchParams();
  if (activeClass !== 'all') query.set('class', activeClass);
  if (groupId) query.set('group', groupId);
  return `/legendaries/${query.size ? `?${query}` : ''}`;
};
const LEGEND_CLASS_IDS = LEGEND_CLASSES.map(cls => cls.id);
// The offer is opened by a tap: its dialog and purchase buttons load then, not with the page.
const LegendariesPaidOffer = lazy(() => import('./legendaries/LegendariesPaidOffer').then(module => ({ default: module.LegendariesPaidOffer })));

export function Legendaries({ data, loading, error, onRetry, legendarySource, onLegendarySourceChange, switchingLegendarySource, onNavigate, authUser, subscriptionStatus, subscriptionLoading, onRefreshSubscription, accessGranted, paidLoading = false, paidFailed = false }: {
  data: LegendariesData; loading: boolean; error: boolean;
  /** Repeats a failed request; without it the failure has no retry action. */
  onRetry?: () => void;
  legendarySource: LegendarySource;
  onLegendarySourceChange: (src: LegendarySource) => void;
  switchingLegendarySource: boolean;
  onNavigate: (tab: string) => void;
  authUser: AuthUser | null;
  subscriptionStatus: SubscriptionStatus | null;
  subscriptionLoading: boolean;
  onRefreshSubscription: () => Promise<SubscriptionStatus | null>;
  /** Access decided by the page (e.g. administrators); defaults to the Arena entitlement. */
  accessGranted?: boolean;
  /** A subscriber's protected figures are on their way / could not be loaded. */
  paidLoading?: boolean;
  paidFailed?: boolean;
}) {
  const { activeClass, groupId, addressGroup, setActiveClass, selectGroup } = useLegendariesLocation(LEGEND_CLASS_IDS);
  const [offer, setOffer] = useState(false);
  const [sortBy, setSortBy] = useState<LegendarySortKey>('winRate');
  const [sortDir, setSortDir] = useState<'desc' | 'asc'>('desc');
  const [sortMenuOpen, setSortMenuOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [modalCard, setModalCard] = useState<{ card: CardData; tier: string } | null>(null);
  const classScrollRef = useRef<HTMLDivElement>(null);
  const sortMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!sortMenuOpen) return;
    const onDocClick = (event: MouseEvent) => {
      if (!sortMenuRef.current?.contains(event.target as Node)) setSortMenuOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [sortMenuOpen]);

  const filtered = useMemo(() => {
    const groups = data.groups ?? [];
    const q = searchQuery.trim().toLowerCase();
    const base = groups.filter(g => {
      const classOk =
        activeClass === 'all'
          ? true
          : g.classKey === activeClass || g.classKey === 'any';
      if (!classOk) return false;
      if (!q) return true;
      const hay = [
        g.keyCard.name,
        ...g.cards.map(c => c.name),
      ].join(' ').toLowerCase();
      return hay.includes(q);
    });
    const dir = sortDir === 'desc' ? -1 : 1;
    return [...base].sort((a, b) => {
      const av = legendarySortValue(a, sortBy, activeClass);
      const bv = legendarySortValue(b, sortBy, activeClass);
      if (av === bv) {
        const aw = legendaryGroupStats(a, activeClass).winRate ?? 0;
        const bw = legendaryGroupStats(b, activeClass).winRate ?? 0;
        return bw - aw;
      }
      if (av === Number.NEGATIVE_INFINITY) return 1;
      if (bv === Number.NEGATIVE_INFINITY) return -1;
      return av > bv ? dir : -dir;
    });
  }, [data.groups, activeClass, sortBy, sortDir, searchQuery]);

  const toLegendaryCardData = useCallback((lc: LegendaryCard): CardData => ({
    name:     lc.name,
    score:    0,
    rarity:   lc.rarity ?? 'legendary',
    cardId:   lc.cardId,
    classKey: lc.classKey ?? 'any',
    source:   lc.source,
    statsContext: lc.statsContext,
    type:     lc.type,
    winrate:  lc.winrate,
    deckWinrate: lc.deckWinrate,
    pickRate: lc.pickRate,
    playedWinrate: lc.playedWinrate,
    inDecks: lc.inDecks,
    arenaScore: lc.arenaScore,
    offerRate: lc.offerRate,
    discardRate: lc.discardRate,
    drawnWinrate: lc.drawnWinrate,
    mulliganWinrate: lc.mulliganWinrate,
    keptRate: lc.keptRate,
    avgCopies: lc.avgCopies,
    totalGames: lc.totalGames,
    cost:     lc.cost,
    imageHa:  lc.imageHa,
    imageRu:  lc.imageRu ?? null,
  }), []);
  // The groups are open to everyone; only the two paid figures need the entitlement.
  const paidUnlocked = Boolean(accessGranted ?? hasSubscriptionEntitlement(subscriptionStatus, 'arena'));
  const hasGroups = (data.groups?.length ?? 0) > 0;
  const paidFlags = data.paidMetrics;
  const openOffer = useCallback((group: LegendaryGroup | null) => {
    if (group) selectGroup(group.keyCard.cardId);
    setOffer(true);
  }, [selectGroup]);
  useEffect(() => { if (paidUnlocked) setOffer(false); }, [paidUnlocked]);
  // Leaving the account drops a paid sort with the paid figures.
  useEffect(() => { if (!paidUnlocked && !subscriptionLoading && isPaidSort(sortBy)) setSortBy('winRate'); }, [paidUnlocked, subscriptionLoading, sortBy]);
  const scrolledTo = useRef<string | null>(null);
  useEffect(() => {
    if (!addressGroup || scrolledTo.current === addressGroup || loading) return;
    const node = document.querySelector(`[data-group-id="${CSS.escape(addressGroup)}"]`);
    if (!node) return;
    scrolledTo.current = addressGroup;
    node.scrollIntoView({ block: 'center' });
  }, [addressGroup, loading, filtered.length]);
  const sourceLabel = LEGENDARY_SOURCE_LABEL[legendarySource];
  const updatedAt = formatLegendaryDate(data.updatedAt);
  const offerGroup = groupId ? data.groups.find(group => group.keyCard.cardId === groupId) ?? null : null;

  return (
    <div className="arena-legendaries-page">
      <SectionBanner title="Легендарки Арены Hearthstone" subtitle="Наборы карт для выбора первой легендарки на Арене" />
      <Breadcrumbs items={[
        { name: 'Главная', href: '/', onClick: () => onNavigate('home') },
        { name: 'Легендарки', href: '/legendaries/' },
      ]} />
      <>
      {/* Source toggle + count row */}
      <div
        className="legendary-toolbar flex items-center justify-between mb-4 -mt-2 flex-wrap gap-2"
        data-tour-id="arena-legendaries-source"
      >
        <div className="legendary-source-toggle flex items-center gap-1 p-1 rounded-xl"
          style={{ background: 'linear-gradient(135deg,#e8d5a0,#d4b87a)', border: '1.5px solid #b8904a' }}>
          {(['hsreplay', 'firestone'] as const).map(src => {
            const active = legendarySource === src;
            return (
              <SourceToggleButton
                key={src}
                source={src}
                label={LEGENDARY_SOURCE_LABEL[src]}
                active={active}
                busy={switchingLegendarySource}
                onClick={() => { if (!active && !switchingLegendarySource) onLegendarySourceChange(src); }}
              />
            );
          })}
        </div>
        {/* The count is data: while groups load it keeps its place but shows no number; with no groups there is none. */}
        {(loading || hasGroups) && (
          <div className={`legendary-count-pill text-sm font-bold px-3 py-1.5 rounded-full flex-shrink-0${loading ? ' invisible' : ''}`}
            aria-hidden={loading || undefined}
            style={{ background: 'linear-gradient(135deg,#ede0c0,#e0cc9e)', border: '1.5px solid #c4a46a' }}>
            {filtered.length} групп
          </div>
        )}
      </div>
      {!loading && hasGroups && (
        <p className="legendary-provenance mb-4 -mt-2 text-xs text-[#735e49]" data-testid="legendary-provenance">
          Источник: {sourceLabel}
          {updatedAt ? <> · обновлено <time dateTime={data.updatedAt ?? undefined}>{updatedAt}</time></> : ' · дата обновления неизвестна'}
          <span className="legendary-provenance__note">. Винрейт и частота выбора открыты, частота предложения и оценка ArenaSmith — по подписке.</span>
        </p>
      )}

      <div className="legendary-sort-bar mb-4 flex flex-wrap items-center gap-2" data-tour-id="arena-legendaries-sort">
        <span className="text-sm font-semibold text-[#6b4c2a]">Сортировка:</span>
        <div className="relative" ref={sortMenuRef}>
          <button
            type="button"
            className="inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-sm font-semibold text-[#3d2208]"
            style={{ background: 'linear-gradient(135deg,#f7e8bf,#ead6a7)', border: '1.5px solid #b8904a' }}
            onClick={() => setSortMenuOpen(open => !open)}
            aria-expanded={sortMenuOpen}
          >
            {LEGENDARY_SORT_OPTIONS.find(opt => opt.id === sortBy)?.label ?? 'Винрейт'}
            <ChevronDown size={14} />
          </button>
          {sortMenuOpen && (
            <div
              className="absolute left-0 z-20 mt-1 min-w-[230px] overflow-hidden rounded-xl shadow-lg"
              style={{ background: '#f7e8bf', border: '1.5px solid #b8904a' }}
            >
              {LEGENDARY_SORT_OPTIONS.map(opt => {
                const active = opt.id === sortBy;
                return (
                  <button
                    type="button"
                    key={opt.id}
                    className={`flex w-full items-center justify-between px-3 py-2 text-left text-sm ${active ? 'font-bold text-[#5d0d13]' : 'text-[#3d2208] hover:bg-[#ead6a7]'}`}
                    style={active ? { background: 'rgba(141,23,29,0.12)' } : undefined}
                    onClick={() => {
                      setSortMenuOpen(false);
                      if (isPaidSort(opt.id) && !paidUnlocked) { openOffer(null); return; }
                      setSortBy(opt.id);
                    }}
                  >
                    <span className="inline-flex items-center gap-1.5">
                      {opt.label}
                      {isPaidSort(opt.id) && !paidUnlocked && <LockKeyhole size={12} aria-label="По подписке" />}
                    </span>
                    <span
                      className="h-3.5 w-3.5 rounded-full border"
                      style={{
                        borderColor: active ? '#8d171d' : '#a88a45',
                        background: active ? '#8d171d' : 'transparent',
                      }}
                    />
                  </button>
                );
              })}
            </div>
          )}
        </div>
        <div className="inline-flex overflow-hidden rounded-lg" style={{ border: '1.5px solid #b8904a' }}>
          <button
            type="button"
            title="По убыванию"
            aria-pressed={sortDir === 'desc'}
            className="px-2.5 py-1.5"
            style={{
              background: sortDir === 'desc' ? '#8d171d' : '#f7e8bf',
              color: sortDir === 'desc' ? '#fff0c8' : '#3d2208',
            }}
            onClick={() => setSortDir('desc')}
          >
            <ArrowDown size={14} />
          </button>
          <button
            type="button"
            title="По возрастанию"
            aria-pressed={sortDir === 'asc'}
            className="px-2.5 py-1.5"
            style={{
              background: sortDir === 'asc' ? '#8d171d' : '#f7e8bf',
              color: sortDir === 'asc' ? '#fff0c8' : '#3d2208',
            }}
            onClick={() => setSortDir('asc')}
          >
            <ArrowUp size={14} />
          </button>
        </div>
        <div className="relative min-w-[220px] flex-1">
          <label className="sr-only" htmlFor="legendary-search">Поиск легендарок</label>
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#8b6c42]" />
          <input
            id="legendary-search"
            type="search"
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            placeholder="Поиск: Йогг-Сарон, Фиракк…"
            className="w-full rounded-lg py-2 pl-9 pr-3 text-sm text-[#3d2208] outline-none"
            style={{ background: '#f7e8bf', border: '1.5px solid #b8904a' }}
          />
        </div>
      </div>

      {/* Class filter nav */}
      <div className="legendary-class-nav mb-5" data-tour-id="arena-legendaries-class">
        <div
          ref={classScrollRef}
          className="legendary-class-tabs flex items-center gap-1.5 sm:gap-2 px-3 py-2.5 rounded-2xl overflow-x-auto scrollbar-hs"
          style={{
            background: 'linear-gradient(135deg,#f4e8cc,#ede0c0)',
            border: '1.5px solid #c4a46a',
            boxShadow: 'inset 0 1px 3px rgba(139,69,19,0.15), 0 2px 6px rgba(0,0,0,0.12)',
          }}
        >
          {LEGEND_CLASSES.map(cls => {
            const isActive = cls.id === activeClass;
            const iconSrc = cls.id !== 'all' && cls.id !== 'any' ? CLASS_ICON[cls.id] : null;
            return (
              <button
                type="button"
                key={cls.id}
                onClick={() => setActiveClass(cls.id)}
                title={cls.name}
                aria-pressed={isActive}
                className="flex min-h-11 min-w-11 flex-shrink-0 items-center justify-center relative transition-all duration-(--motion-base)"
                style={{ transform: isActive ? 'scale(1.15)' : 'scale(1)', filter: isActive ? 'none' : 'grayscale(0.2) brightness(0.85)' }}
              >
                <div
                  className="w-9 h-9 sm:w-10 sm:h-10 rounded-full flex items-center justify-center overflow-hidden"
                  style={{
                    background: `radial-gradient(circle at 35% 35%, ${cls.color}ff, ${cls.color}aa)`,
                    boxShadow: isActive
                      ? `0 0 0 2.5px #fcd34d, 0 0 10px rgba(252,211,77,0.55), 0 3px 8px rgba(0,0,0,0.45)`
                      : `0 0 0 1.5px rgba(0,0,0,0.35), 0 2px 5px rgba(0,0,0,0.3), inset 0 1px 2px rgba(255,255,255,0.2)`,
                  }}
                >
                  {cls.id === 'all' ? (
                    <Star size={16} className="text-[#fcd34d]" />
                  ) : iconSrc ? (
                    // Lazy keeps the icons out of React's head preloads, which went ahead of the CSS.
                    // Phones may still fetch them inside the guest paywall's hidden preview.
                    <img src={iconSrc} alt={cls.name} className="w-6 h-6 sm:w-7 sm:h-7 object-contain" loading="lazy" decoding="async" draggable={false} />
                  ) : (
                    <span className="text-white/80 text-sm font-hs">⚔</span>
                  )}
                </div>
                {isActive && (
                  <div className="absolute -bottom-1 left-1/2 -translate-x-1/2 w-1 h-1 rounded-full bg-[#fcd34d]"
                    style={{ boxShadow: '0 0 4px rgba(252,211,77,0.8)' }} />
                )}
              </button>
            );
          })}
        </div>
      </div>

      {error && hasGroups && (
        <div className="flex items-center gap-2 text-[#8b6c42] text-xs mb-5 px-3 py-2 rounded-lg bg-[#8b4513]/10 border border-[#8b4513]/20">
          <AlertTriangle size={13} /><span>Не удалось обновить легендарные группы. Показываем то, что есть.</span>
        </div>
      )}

      {data.warning && !loading && (
        <div className="flex items-center gap-2 text-[#8b6c42] text-xs mb-5 px-3 py-2 rounded-lg bg-[#1a2a3a]/10 border border-[#60a5fa]/20">
          <AlertTriangle size={13} /><span>Источник временно недоступен — показан последний сохранённый снимок{updatedAt ? ` от ${updatedAt}` : ''}</span>
        </div>
      )}

      {loading ? (
        <LegendariesSkeleton />
      ) : !hasGroups ? (
        // No groups at all is a missing snapshot, never an empty ranking.
        <AsyncSurfaceState variant="error" className="mb-5" title="Данные временно недоступны"
          message="Обновим автоматически. Можно повторить сейчас." actionLabel="Повторить" onAction={onRetry} />
      ) : filtered.length === 0 ? (
        <div className="legendary-empty text-center py-14 rounded-2xl"
          style={{ background: 'linear-gradient(135deg,#ede0c0,#e0cc9e)', border: '2px dashed #c4a46a' }}>
          <div className="text-4xl mb-3" aria-hidden="true">⭐</div>
          <p className="text-xl font-hs text-[#8b4513] tracking-wide">Групп по этому запросу нет</p>
          <p className="text-[#8b6c42] mt-2 text-sm">Попробуйте другое название карты или выберите другой класс.</p>
        </div>
      ) : (
        <div className="legendary-groups-grid grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {filtered.map((group, idx) => {
            const stats = legendaryGroupStats(group, activeClass);
            const footer = [
              { label: 'Винрейт', value: formatLegendaryStat(stats.winRate, 'pct'), tone: metricTone(stats.winRate, 'pct') },
              { label: 'Частота выбора', value: formatLegendaryStat(stats.pickRate, 'pct'), tone: metricTone(stats.pickRate, 'pct') },
            ];
            const paidProps = { unlocked: paidUnlocked, loading: paidLoading, failed: paidFailed, onLocked: () => openOffer(group) };
            return (
            <div
              key={`${group.keyCard.cardId}-${idx}`}
              data-rank={idx + 1}
              data-group-id={group.keyCard.cardId}
              data-selected={groupId === group.keyCard.cardId ? 'true' : undefined}
              data-tour-id={idx === 0 ? 'arena-legendaries-results' : undefined}
              className="legendary-group-card card-hover rounded-2xl flex flex-col items-center p-4 gap-3 cursor-default"
              style={{
                background: 'linear-gradient(145deg,#ede0c0,#e0cc9e)',
                border: '1.5px solid #c4a46a',
              }}
            >
              <span className="legendary-group-rank" aria-label={`Место ${idx + 1}`}>{idx + 1}</span>
              <div className="legendary-group-main flex flex-col items-center gap-3 w-full">
              <LegendaryCardThumb
                card={group.keyCard}
                size="lg"
                onClick={() => setModalCard({ card: toLegendaryCardData(group.keyCard), tier: 'S' })}
              />

              <div className="legendary-group-heading flex flex-col items-center gap-1 w-full">
                <span className="font-hs text-[#3d2208] text-base text-center leading-tight">{group.keyCard.name}</span>
                <span
                  className="legendary-winrate-badge px-3 py-1 rounded-full text-white text-xs font-bold shadow-md"
                  style={{ background: winRateBadgeColor(stats.winRate) }}
                >
                  {stats.winRate != null ? formatLegendaryStat(stats.winRate, 'pct') : 'Нет данных'} винрейт
                </span>
                <span className="legendary-sample text-[11px] text-[#735e49]">
                  {group.totalGames ? `Выборка: ${group.totalGames.toLocaleString('ru-RU')} игр` : 'Выборка: нет данных'}
                </span>
                {/* A phone's first screen shows the line-up as text; the card renders below carry the same names. */}
                {group.cards.length > 0 && <span className="legendary-group-composition" aria-hidden="true">
                  Состав: {group.cards.map(card => card.name).join(', ')}
                </span>}
              </div>
              </div>

              {group.cards.length > 0 && (
                <>
                  <div className="legendary-group-divider w-full h-px" />
                  <div className="flex gap-2 justify-center flex-wrap">
                    {group.cards.map((pc, ci) => (
                      <div key={`${pc.cardId}-${ci}`} className="flex flex-col items-center gap-0.5">
                        <LegendaryCardThumb
                          card={pc}
                          size="sm"
                          onClick={() => setModalCard({ card: toLegendaryCardData(pc), tier: 'C' })}
                        />
                        <span className="text-[11px] text-[#6b4c2a] text-center leading-tight max-w-[80px]">{pc.name}</span>
                      </div>
                    ))}
                  </div>
                </>
              )}

              <div className="legendary-stats-footer w-full grid grid-cols-2 sm:grid-cols-4 gap-1.5 pt-1">
                {footer.map(stat => (
                  <div
                    key={stat.label}
                    className="min-w-0 rounded px-1.5 py-1.5 text-center"
                    style={{
                      background: 'rgba(247, 232, 191, 0.55)',
                      border: '1px solid rgba(97, 56, 24, 0.22)',
                    }}
                  >
                    <div className="truncate text-[11px] leading-tight text-[#735e49]">{stat.label}</div>
                    <div className={`text-sm font-black leading-tight ${stat.tone}`}>{stat.value}</div>
                  </div>
                ))}
                <LegendaryPaidStat metric="offerRate" value={stats.offerRate} tone={metricTone(stats.offerRate, 'pct')}
                  available={paidAvailable(paidFlags, 'offerRate')} {...paidProps} />
                <LegendaryPaidStat metric="score" value={stats.score} tone={metricTone(stats.score, 'score')}
                  available={paidAvailable(paidFlags, 'score')} {...paidProps} />
              </div>
            </div>
            );
          })}
        </div>
      )}

      {modalCard && (
        <CardModal card={modalCard.card} tier={modalCard.tier} onClose={() => setModalCard(null)} />
      )}
      {offer && !paidUnlocked && (
        <Suspense fallback={null}>
          <LegendariesPaidOffer groupName={offerGroup?.keyCard.name ?? null} returnTo={legendariesAddress(activeClass, groupId)} signedIn={Boolean(authUser)}
            checking={subscriptionLoading} onRefresh={onRefreshSubscription} onClose={() => setOffer(false)} />
        </Suspense>
      )}
      </>
    </div>
  );
}
