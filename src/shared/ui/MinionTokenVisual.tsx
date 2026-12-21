'use client';

import { useState } from 'react';
import {
  TOKEN_GEOMETRY,
  formatMinionStat,
  minionAttackTone,
  minionBottomBadge,
  minionHealthTone,
  minionPortraitUrl,
  minionStatFontSize,
  minionThumbUrl,
  normalizeMinionKeywords,
  type BoardMinionCard,
} from './minionBoardModel';
import {
  FROZEN_SHARDS_PATHS,
  SILENCED_BADGE,
  TRIGGER_BOLT_PATH,
} from './minionBoardSvg';

type OverlayProps = {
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
};

function MinionTokenOverlaySvg({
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
}: OverlayProps) {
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
        <g>
          <circle cx={SILENCED_BADGE.cx} cy={SILENCED_BADGE.cy} r={SILENCED_BADGE.r} fill="#251313" stroke="#d8a872" strokeWidth="1.3" />
          {SILENCED_BADGE.cross.map((d, i) => (
            <path key={i} d={d} fill="none" stroke="#ef5350" strokeWidth="2.2" strokeLinecap="round" />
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
