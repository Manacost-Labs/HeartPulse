import {
  formatMinionStat,
  minionAttackTone,
  minionBottomBadge,
  minionHealthTone,
  minionStatFontSize,
  normalizeMinionKeywords,
  TOKEN_GEOMETRY,
  type BoardMinionCard,
  type MinionKeyword,
  type TokenRect,
} from '@/shared/minionBoard';
import {
  FROZEN_SHARDS_PATHS,
  LEGENDARY_CREST_PATHS,
  SILENCED_CROSS_PATHS,
  TRIGGER_BOLT_PATH,
} from '@/src/shared/ui/minionBoardSvg';

export type OgTokenAssetKey =
  | 'frame'
  | 'frame-golden'
  | 'attack'
  | 'health'
  | 'taunt'
  | 'divine-shield'
  | 'reborn'
  | 'stealth'
  | 'poison'
  | 'deathrattle';

export type OgTokenAssets = Partial<Record<OgTokenAssetKey, string | null>>;

const STAT_TEXT_SHADOW =
  '-2px -2px 0 #050508, 2px -2px 0 #050508, -2px 2px 0 #050508, 2px 2px 0 #050508, '
  + '0 -2px 0 #050508, 0 2px 0 #050508, -2px 0 0 #050508, 2px 0 0 #050508';

/** Lists only the token overlay assets actually referenced by a board row. */
export function requiredOgTokenAssets(minions: readonly BoardMinionCard[]): OgTokenAssetKey[] {
  const needed = new Set<OgTokenAssetKey>(['attack', 'health']);
  for (const minion of minions.slice(0, 7)) {
    needed.add(minion.golden ? 'frame-golden' : 'frame');
    const keywords = normalizeMinionKeywords(minion.keywords);
    if (keywords.includes('TAUNT')) needed.add('taunt');
    if (keywords.includes('STEALTH')) needed.add('stealth');
    if (keywords.includes('DIVINE_SHIELD')) needed.add('divine-shield');
    if (keywords.includes('REBORN')) needed.add('reborn');
    const bottom = minionBottomBadge(keywords);
    if (bottom === 'poison') needed.add('poison');
    if (bottom === 'deathrattle') needed.add('deathrattle');
  }
  return [...needed];
}

function scaleRect(rect: TokenRect, scale: number) {
  return {
    left: Math.round(rect.x * scale),
    top: Math.round(rect.y * scale),
    width: Math.round(rect.width * scale),
    height: Math.round(rect.height * scale),
  };
}

function WindOverlay({ mega, width, height }: { mega: boolean; width: number; height: number }) {
  return (
    <svg width={width} height={height} viewBox="0 0 88 120" style={{ position: 'absolute', left: 0, top: 0 }}>
      <path d={TOKEN_GEOMETRY.windGust} fill="rgba(235, 246, 255, 0.88)" />
      {mega ? <path d={TOKEN_GEOMETRY.windStreak} fill="rgba(204, 244, 255, 0.94)" /> : null}
    </svg>
  );
}

function VectorOverlays({
  keywords,
  legendary,
  golden,
  triggerBadge,
  width,
  height,
}: {
  keywords: readonly MinionKeyword[];
  legendary: boolean;
  golden: boolean;
  triggerBadge: boolean;
  width: number;
  height: number;
}) {
  const has = (kw: MinionKeyword) => keywords.includes(kw);
  const frozen = has('FROZEN');
  const immune = has('IMMUNE');
  const untargetable = has('UNTARGETABLE');
  const silenced = has('SILENCED');
  if (!legendary && !frozen && !immune && !untargetable && !silenced && !triggerBadge) return null;

  return (
    <svg width={width} height={height} viewBox="0 0 88 120" style={{ position: 'absolute', left: 0, top: 0 }}>
      {legendary ? (
        <g>
          <path d={LEGENDARY_CREST_PATHS.outer} fill={golden ? '#f6d475' : '#c9b38b'} stroke="#2d1c0c" strokeWidth="1.2" />
          <path d={LEGENDARY_CREST_PATHS.highlight} fill={golden ? '#fff2bc' : '#efe3c6'} opacity="0.85" />
        </g>
      ) : null}
      {frozen ? (
        <g>
          <ellipse cx="44" cy="62" rx="30" ry="40" fill="rgba(116, 206, 255, 0.28)" stroke="rgba(182, 236, 255, 0.9)" strokeWidth="2.4" />
          {FROZEN_SHARDS_PATHS.map((d, i) => (
            <path key={i} d={d} fill="rgba(216, 246, 255, 0.72)" />
          ))}
        </g>
      ) : null}
      {immune ? (
        <ellipse cx="44" cy="61" rx="33.5" ry="43.5" fill="none" stroke="rgba(200, 158, 255, 0.88)" strokeWidth="3" />
      ) : null}
      {untargetable ? (
        <ellipse cx="44" cy="61" rx="31.5" ry="41.5" fill="none" stroke="rgba(90, 226, 208, 0.85)" strokeWidth="2.4" strokeDasharray="5 3" />
      ) : null}
      {silenced ? (
        <g stroke="#e03a2f" strokeWidth="5.2" strokeLinecap="round">
          {SILENCED_CROSS_PATHS.map((d, i) => <path key={i} d={d} />)}
        </g>
      ) : null}
      {triggerBadge ? (
        <g>
          <circle cx="44" cy="107" r="7.5" fill="#2c2214" stroke="#f2cf70" strokeWidth="1.5" />
          <path d={TRIGGER_BOLT_PATH} fill="#ffd95c" />
        </g>
      ) : null}
    </svg>
  );
}

function OgMinionToken({
  minion,
  portraitUri,
  assets,
  width,
  height,
}: {
  minion: BoardMinionCard;
  portraitUri: string | null;
  assets: OgTokenAssets;
  width: number;
  height: number;
}) {
  const scale = width / TOKEN_GEOMETRY.width;
  const keywords = normalizeMinionKeywords(minion.keywords);
  const has = (kw: MinionKeyword) => keywords.includes(kw);
  const golden = minion.golden === true;
  const bottom = minionBottomBadge(keywords);
  const aperture = scaleRect(TOKEN_GEOMETRY.aperture, scale);
  const attackRect = scaleRect(TOKEN_GEOMETRY.attack, scale);
  const healthRect = scaleRect(TOKEN_GEOMETRY.health, scale);
  const frameUri = golden ? assets['frame-golden'] : assets.frame;
  const attackText = formatMinionStat(minion.attack);
  const healthText = formatMinionStat(minion.health);
  const attackColor = TOKEN_GEOMETRY.statColors[minionAttackTone(minion.attack, minion.baseAttack)];
  const healthColor = TOKEN_GEOMETRY.statColors[minionHealthTone(minion.health, minion.baseHealth, minion.damaged)];
  const statBoxW = Math.round(32 * scale);
  const statBoxH = Math.round(22 * scale);

  return (
    <div style={{ display: 'flex', position: 'relative', width, height, margin: '0 2px' }}>
      {has('TAUNT') && assets.taunt ? (
        <img src={assets.taunt} width={width} height={height} alt="" style={{ position: 'absolute', left: 0, top: 0, width, height, objectFit: 'contain' }} />
      ) : null}
      {has('WINDFURY') || has('MEGA_WINDFURY') ? (
        <WindOverlay mega={has('MEGA_WINDFURY')} width={width} height={height} />
      ) : null}
      <div
        style={{
          display: 'flex',
          position: 'absolute',
          left: aperture.left,
          top: aperture.top,
          width: aperture.width,
          height: aperture.height,
          borderRadius: '50%',
          overflow: 'hidden',
          background: '#1a110b',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        {portraitUri ? (
          <img src={portraitUri} width={aperture.width} height={aperture.height} alt="" style={{ width: aperture.width, height: aperture.height, objectFit: 'cover' }} />
        ) : (
          <span style={{ fontSize: Math.round(24 * scale), color: '#8d7354' }}>{minion.name.slice(0, 1).toUpperCase()}</span>
        )}
      </div>
      {frameUri ? (
        <img src={frameUri} width={width} height={height} alt="" style={{ position: 'absolute', left: 0, top: 0, width, height, objectFit: 'contain' }} />
      ) : null}
      {has('STEALTH') && assets.stealth ? (
        <img src={assets.stealth} width={width} height={height} alt="" style={{ position: 'absolute', left: 0, top: 0, width, height, objectFit: 'contain' }} />
      ) : null}
      <VectorOverlays
        keywords={keywords}
        legendary={minion.legendary === true}
        golden={golden}
        triggerBadge={bottom === 'trigger'}
        width={width}
        height={height}
      />
      {has('DIVINE_SHIELD') && assets['divine-shield'] ? (
        <img src={assets['divine-shield']} width={width} height={height} alt="" style={{ position: 'absolute', left: 0, top: 0, width, height, objectFit: 'contain' }} />
      ) : null}
      {has('REBORN') && assets.reborn ? (
        <img src={assets.reborn} width={width} height={height} alt="" style={{ position: 'absolute', left: 0, top: 0, width, height, objectFit: 'contain' }} />
      ) : null}
      {bottom === 'poison' && assets.poison ? (
        <img src={assets.poison} {...scaleRect(TOKEN_GEOMETRY.vial, scale)} alt="" style={{ position: 'absolute', ...scaleRect(TOKEN_GEOMETRY.vial, scale), objectFit: 'contain' }} />
      ) : null}
      {bottom === 'deathrattle' && assets.deathrattle ? (
        <img src={assets.deathrattle} {...scaleRect(TOKEN_GEOMETRY.deathrattle, scale)} alt="" style={{ position: 'absolute', ...scaleRect(TOKEN_GEOMETRY.deathrattle, scale), objectFit: 'contain' }} />
      ) : null}
      {assets.attack ? (
        <img src={assets.attack} width={attackRect.width} height={attackRect.height} alt="" style={{ position: 'absolute', ...attackRect, objectFit: 'contain' }} />
      ) : null}
      {assets.health ? (
        <img src={assets.health} width={healthRect.width} height={healthRect.height} alt="" style={{ position: 'absolute', ...healthRect, objectFit: 'contain' }} />
      ) : null}
      <div
        style={{
          display: 'flex',
          position: 'absolute',
          left: Math.round(TOKEN_GEOMETRY.attackCenter.x * scale - statBoxW / 2),
          top: Math.round(TOKEN_GEOMETRY.attackCenter.y * scale - statBoxH / 2),
          width: statBoxW,
          height: statBoxH,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <span style={{ fontSize: Math.round(minionStatFontSize(attackText) * scale), color: attackColor, textShadow: STAT_TEXT_SHADOW, lineHeight: 1 }}>
          {attackText}
        </span>
      </div>
      <div
        style={{
          display: 'flex',
          position: 'absolute',
          left: Math.round(TOKEN_GEOMETRY.healthCenter.x * scale - statBoxW / 2),
          top: Math.round(TOKEN_GEOMETRY.healthCenter.y * scale - statBoxH / 2),
          width: statBoxW,
          height: statBoxH,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <span style={{ fontSize: Math.round(minionStatFontSize(healthText) * scale), color: healthColor, textShadow: STAT_TEXT_SHADOW, lineHeight: 1 }}>
          {healthText}
        </span>
      </div>
    </div>
  );
}

/** Satori-compatible Mino-style board row for Open Graph replay previews. */
export function OgMinionBoard({
  minions,
  portraits,
  assets,
  tokenWidth = 108,
}: {
  minions: readonly BoardMinionCard[];
  portraits: readonly (string | null)[];
  assets: OgTokenAssets;
  tokenWidth?: number;
}) {
  const height = Math.round((tokenWidth * TOKEN_GEOMETRY.height) / TOKEN_GEOMETRY.width);
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', marginTop: 18 }}>
      {minions.slice(0, 7).map((minion, index) => (
        <OgMinionToken
          key={`${minion.cardId}-${index}`}
          minion={minion}
          portraitUri={portraits[index] ?? null}
          assets={assets}
          width={tokenWidth}
          height={height}
        />
      ))}
    </div>
  );
}
