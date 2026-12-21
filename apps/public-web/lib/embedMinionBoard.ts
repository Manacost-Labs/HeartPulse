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
} from '@/src/shared/ui/minionBoardModel';
import {
  FROZEN_SHARDS_PATHS,
  SILENCED_BADGE,
  TRIGGER_BOLT_PATH,
} from '@/src/shared/ui/minionBoardSvg';

function escapeHtml(value: unknown): string {
  return String(value ?? '').replace(/[&<>"']/g, char => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char] as string));
}

export const EMBED_BOARD_STYLE = `
.hp-mino-board{background:transparent;margin:2px 0 4px}
.hp-mino-lineup{--hp-cols:7;--hp-gap:3px;--hp-tok-max:66px;display:flex;flex-wrap:wrap;justify-content:center;align-items:center;gap:4px var(--hp-gap);width:100%;margin:0;padding:0;list-style:none}
.hp-mino-slot{flex:0 0 calc((100% - (var(--hp-cols) - 1)*var(--hp-gap))/var(--hp-cols));min-width:0}
.hp-mino-btn{position:relative;display:block;width:min(100%,var(--hp-tok-max));aspect-ratio:88/120;margin:0 auto;padding:0;border:0;border-radius:36%;background:transparent;cursor:pointer;touch-action:manipulation;-webkit-tap-highlight-color:transparent}
.hp-mino-btn:focus-visible{z-index:2;outline:2px solid #45a5e5;outline-offset:-2px}
.hp-mino-btn[aria-expanded="true"]{z-index:3}
.hp-mino-tok{position:relative;display:block;width:100%;height:100%;pointer-events:none;transition:transform 170ms cubic-bezier(.2,.75,.24,1)}
.hp-mino-btn[aria-expanded="true"] .hp-mino-tok{transform:translateY(-3px) scale(1.04)}
.hp-mino-l,.hp-mino-svg{position:absolute;inset:0;display:block;width:100%;height:100%;max-width:none;margin:0;border:0;pointer-events:none}
.hp-mino-svg{overflow:visible}
.hp-mino-pm{position:absolute;inset:0;-webkit-mask:url('/bg-tokens-v1/portrait-mask.webp') center/100% 100% no-repeat;mask:url('/bg-tokens-v1/portrait-mask.webp') center/100% 100% no-repeat}
.hp-mino-pm.is-g{-webkit-mask-image:url('/bg-tokens-v1/portrait-mask-golden.webp');mask-image:url('/bg-tokens-v1/portrait-mask-golden.webp')}
.hp-mino-ps{position:absolute;left:16.288%;top:18.611%;width:67.424%;height:66.389%;overflow:hidden;border-radius:50%;background:#2b1d14}
.hp-mino-ps img{display:block;width:100%;height:100%;object-fit:cover;object-position:50% 46%}
.hp-mino-g{position:absolute;display:block;max-width:none}
.hp-mino-g.atk{left:8.795%;top:61.567%;width:29.057%;height:22.658%}
.hp-mino-g.hp{left:64.034%;top:54.75%;width:25.318%;height:27.733%}
.hp-mino-g.poi{left:42.898%;top:85.083%;width:14.205%;height:14%}
.hp-mino-g.dr{left:40.909%;top:84.267%;width:18.182%;height:9.792%}
.hp-mino-st{font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;font-weight:800;paint-order:stroke fill;stroke:#050508;stroke-width:3.2;stroke-linejoin:round}
.hp-mino-pv-layer{position:fixed;inset:0;z-index:1000;pointer-events:none}
.hp-mino-pv{position:absolute;margin:0;padding:0;border:0;background:transparent;filter:drop-shadow(0 8px 18px rgba(12,8,5,.55))}
.hp-mino-pv img{display:block;width:100%;height:auto;border:0}
@media (max-width:479px){
main{padding:8px 10px 6px}
.hp-title{font-size:15.5px;line-height:1.22;margin:0 0 2px}
.hp-meta{font-size:12px;margin:0 0 3px}
.hp-heroes--bg-board{display:none}
.hp-board-label{margin:2px 0 2px}
.hp-mino-board{margin:0 0 4px}
.hp-mino-lineup{--hp-cols:4;--hp-gap:4px;--hp-tok-max:58px;gap:3px var(--hp-gap)}
.hp-open{margin-top:4px;padding:4px 10px;font-size:12px}
.hp-foot{padding:4px 10px;font-size:11px}
.hp-legal{padding:0 10px 4px;font-size:9.5px;line-height:1.25}
}
@media (prefers-reduced-motion:reduce){.hp-mino-tok{transition:none}.hp-mino-btn[aria-expanded="true"] .hp-mino-tok{transform:none}}
`;

/** Self-contained Mino-style full-card preview script for replay embed iframes (CSP sha256 hashed). */
export const EMBED_BOARD_SCRIPT = `(function(){var btns=Array.prototype.slice.call(document.querySelectorAll('.hp-mino-btn'));if(!btns.length)return;var layer=document.createElement('div');layer.className='hp-mino-pv-layer';document.body.appendChild(layer);var rm=window.matchMedia('(prefers-reduced-motion: reduce)');var hov=null,foc=null,pin=null,cur=null,tmr=0;function fit(el,btn){var a=btn.getBoundingClientRect(),m=6,g=4,vw=document.documentElement.clientWidth,vh=window.innerHeight,asp=512/714,dw=Math.min(200,Math.max(80,vw-m*2)),dh=dw/asp,ab=Math.max(0,a.top-m-g),bl=Math.max(0,vh-a.bottom-m-g),pa=ab>=dh||ab>=bl,sp=pa?ab:bl,fb=sp>=dh*.7,ah=fb?sp:Math.max(0,vh-m*2),h=Math.min(dh,ah),w=h*asp,ax=(a.left+a.right)/2,l=Math.max(m,Math.min(ax-w/2,vw-w-m)),t=fb?(pa?a.top-h-g:a.bottom+g):(vh-h)/2;el.style.width=w+'px';el.style.left=l+'px';el.style.top=t+'px';}function hide(){if(!cur)return;cur.btn.setAttribute('aria-expanded','false');cur.btn.removeAttribute('aria-describedby');cur.el.remove();cur=null;}function show(){tmr=0;var i=hov!==null?hov:foc!==null?foc:pin;if(cur&&cur.i===i)return;hide();if(i===null)return;var b=btns[i],f=document.createElement('figure'),img=document.createElement('img');f.id='hp-mino-pv';f.className='hp-mino-pv';f.setAttribute('role','tooltip');img.alt=b.getAttribute('data-name')||'';img.src=b.getAttribute('data-card')||'';img.onerror=function(){var fb=b.getAttribute('data-fallback');if(fb&&img.src.indexOf(fb)===-1)img.src=fb;};f.appendChild(img);layer.appendChild(f);fit(f,b);b.setAttribute('aria-expanded','true');b.setAttribute('aria-describedby',f.id);cur={i:i,btn:b,el:f};}function sched(d){clearTimeout(tmr);if(d&&!rm.matches)tmr=setTimeout(show,d);else show();}function dismiss(){hov=foc=pin=null;sched(0);}btns.forEach(function(b,i){b.addEventListener('pointerenter',function(e){if(e.pointerType==='touch')return;hov=i;sched(65);});b.addEventListener('pointerleave',function(){if(hov!==i)return;hov=null;sched(80);});b.addEventListener('focus',function(){if(!b.matches(':focus-visible'))return;foc=i;sched(0);});b.addEventListener('blur',function(){if(foc===i){foc=null;sched(0);}});b.addEventListener('click',function(e){if(e.pointerType==='mouse'&&e.detail>0)return;if(pin===i){dismiss();return;}pin=i;sched(0);});});document.addEventListener('pointerdown',function(e){if(!e.target.closest||!e.target.closest('.hp-mino-btn'))dismiss();});document.addEventListener('keydown',function(e){if(e.key==='Escape')dismiss();});function rf(){if(cur)fit(cur.el,cur.btn);}window.addEventListener('resize',rf);window.addEventListener('scroll',rf);})();`;

function overlaySvg(minion: BoardMinionCard, keywords: readonly string[], bottomBadge: string | null): string {
  const has = (kw: string) => keywords.includes(kw);
  const attackText = formatMinionStat(minion.attack);
  const healthText = formatMinionStat(minion.health);
  const attackColor = TOKEN_GEOMETRY.statColors[minionAttackTone(minion.attack, minion.baseAttack)];
  const healthColor = TOKEN_GEOMETRY.statColors[minionHealthTone(minion.health, minion.baseHealth, minion.damaged === true)];
  const { attackCenter, healthCenter, windGust, windStreak } = TOKEN_GEOMETRY;
  const parts: string[] = [];

  if (has('FROZEN')) {
    parts.push(`<g opacity="0.82"><ellipse cx="44" cy="62" rx="28.5" ry="38.5" fill="rgba(120,215,255,0.34)" stroke="#aef0ff" stroke-width="2.4"/>${
      FROZEN_SHARDS_PATHS.map(d => `<path d="${d}" fill="rgba(220,248,255,0.62)" stroke="#7ed8f8" stroke-width="0.7"/>`).join('')
    }</g>`);
  }
  if (has('IMMUNE')) parts.push('<ellipse cx="44" cy="61" rx="33.5" ry="43.5" fill="none" stroke="#c89eff" stroke-width="3" opacity="0.88"/>');
  if (has('UNTARGETABLE')) parts.push('<ellipse cx="44" cy="61" rx="31.5" ry="41.5" fill="none" stroke="#5ae2d0" stroke-width="2.2" stroke-dasharray="5 3" opacity="0.85"/>');
  if (has('WINDFURY') || has('MEGA_WINDFURY')) {
    parts.push(`<g><path d="${windGust}" fill="none" stroke="#d9e8f5" stroke-width="3.2" stroke-linejoin="round" opacity="0.35"/><path d="${windGust}" fill="#d9e8f5" stroke="#181210" stroke-width="0.8" stroke-linejoin="round" opacity="0.82"/>${
      has('MEGA_WINDFURY')
        ? `<path d="${windStreak}" fill="none" stroke="#d9e8f5" stroke-width="2.8" stroke-linejoin="round" opacity="0.35"/><path d="${windStreak}" fill="#d9e8f5" stroke="#181210" stroke-width="0.7" stroke-linejoin="round" opacity="0.82"/>`
        : ''
    }</g>`);
  }
  if (has('SILENCED')) {
    parts.push(`<g><circle cx="${SILENCED_BADGE.cx}" cy="${SILENCED_BADGE.cy}" r="${SILENCED_BADGE.r}" fill="#251313" stroke="#d8a872" stroke-width="1.3"/>${
      SILENCED_BADGE.cross.map(d => `<path d="${d}" fill="none" stroke="#ef5350" stroke-width="2.2" stroke-linecap="round"/>`).join('')
    }</g>`);
  }
  if (bottomBadge === 'trigger') {
    parts.push(`<path d="${TRIGGER_BOLT_PATH}" fill="#ffd94a" stroke="#2b1705" stroke-width="1.4" stroke-linejoin="round"/>`);
  }
  parts.push(`<text x="${attackCenter.x}" y="${attackCenter.y}" font-size="${minionStatFontSize(attackText)}" fill="${attackColor}" text-anchor="middle" dominant-baseline="central" class="hp-mino-st">${escapeHtml(attackText)}</text>`);
  parts.push(`<text x="${healthCenter.x}" y="${healthCenter.y}" font-size="${minionStatFontSize(healthText)}" fill="${healthColor}" text-anchor="middle" dominant-baseline="central" class="hp-mino-st">${escapeHtml(healthText)}</text>`);

  return `<svg class="hp-mino-svg" viewBox="0 0 88 120" aria-hidden="true">${parts.join('')}</svg>`;
}

/** Renders the Mino-style minion lineup as escaped static HTML for `/embed/replay/<id>/`. */
export function renderEmbedMinionBoard(minions: readonly BoardMinionCard[]): string {
  if (!minions.length) return '';
  const base = TOKEN_GEOMETRY.assetBase;
  const items = minions.slice(0, 7).map(minion => {
    const golden = minion.golden === true;
    const keywords = normalizeMinionKeywords(minion.keywords);
    const has = (kw: string) => keywords.includes(kw as BoardMinionCard['keywords'] extends readonly (infer K)[] | undefined ? K : never);
    const bottomBadge = minionBottomBadge(keywords);
    const label = escapeHtml(minionAriaLabel(minion));
    const cardName = escapeHtml(minion.name);
    const cardUrl = escapeHtml(minionFullCardUrl(minion.cardId));
    const fallbackUrl = escapeHtml(minionThumbUrl(minion.cardId));
    const portraitUrl = escapeHtml(minionPortraitUrl(minion.cardId));

    const layers = [
      has('TAUNT') ? `<img class="hp-mino-l" src="${base}/taunt.webp" alt="">` : '',
      `<span class="hp-mino-pm${golden ? ' is-g' : ''}"><span class="hp-mino-ps"><img src="${portraitUrl}" alt="" loading="lazy" decoding="async"></span></span>`,
      has('STEALTH') ? `<img class="hp-mino-l" src="${base}/stealth.webp" alt="">` : '',
      `<img class="hp-mino-l" src="${base}/${golden ? 'frame-golden' : 'frame'}.webp" alt="">`,
      has('REBORN') ? `<img class="hp-mino-l" src="${base}/reborn.webp" alt="">` : '',
      has('DIVINE_SHIELD') ? `<img class="hp-mino-l" src="${base}/divine-shield.webp" alt="">` : '',
      bottomBadge === 'deathrattle' ? `<img class="hp-mino-g dr" src="${base}/deathrattle.webp" alt="">` : '',
      `<img class="hp-mino-g atk" src="${base}/attack.webp" alt="">`,
      `<img class="hp-mino-g hp" src="${base}/health.webp" alt="">`,
      bottomBadge === 'poison' ? `<img class="hp-mino-g poi" src="${base}/poison.webp" alt="">` : '',
      overlaySvg(minion, keywords, bottomBadge),
    ].join('');

    return `<li class="hp-mino-slot"><button type="button" class="hp-mino-btn" aria-label="${label}" aria-expanded="false" data-name="${cardName}" data-card="${cardUrl}" data-fallback="${fallbackUrl}"><span class="hp-mino-tok" aria-hidden="true">${layers}</span></button></li>`;
  }).join('');

  return `<div class="hp-mino-board"><ul class="hp-mino-lineup" aria-label="Итоговый стол">${items}</ul></div>`;
}
