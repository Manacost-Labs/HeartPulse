/**
 * Full-card preview placement math ported from Manacost-Labs/Mino (`web/board.js`):
 * fits the preview beside the hovered/focused/tapped minion, clamps to the viewport,
 * and computes the short motion vector from the minion's center.
 */

export type PreviewPlacement = {
  width: number;
  height: number;
  left: number;
  top: number;
  /** Initial/exit transform for Web Animations API reveal/retire. */
  shiftedTransform: string;
};

const CARD_ASPECT = 512 / 714;
const DESIRED_WIDTH = 276;
const MARGIN = 8;
const GAP = 6;

export function fitMinionCardPreview(
  anchor: { left: number; right: number; top: number; bottom: number },
  viewportWidth: number,
  viewportHeight: number,
): PreviewPlacement {
  const desiredWidth = Math.min(DESIRED_WIDTH, Math.max(0, viewportWidth - MARGIN * 2));
  const desiredHeight = desiredWidth / CARD_ASPECT;
  const above = Math.max(0, anchor.top - MARGIN - GAP);
  const below = Math.max(0, viewportHeight - anchor.bottom - MARGIN - GAP);
  const placeAbove = above >= desiredHeight || above >= below;
  const space = placeAbove ? above : below;
  const fitBesideAnchor = space >= desiredHeight * 0.72;
  const availableHeight = fitBesideAnchor ? space : Math.max(0, viewportHeight - MARGIN * 2);
  const height = Math.min(desiredHeight, availableHeight);
  const width = height * CARD_ASPECT;
  const anchorX = (anchor.left + anchor.right) / 2;
  const anchorY = (anchor.top + anchor.bottom) / 2;
  const left = Math.max(MARGIN, Math.min(anchorX - width / 2, viewportWidth - width - MARGIN));
  const top = fitBesideAnchor
    ? (placeAbove ? anchor.top - height - GAP : anchor.bottom + GAP)
    : (viewportHeight - height) / 2;
  const originX = anchorX - left - width / 2;
  const originY = anchorY - top - height / 2;
  const shiftX = Math.max(-28, Math.min(28, originX * 0.2));
  const shiftY = Math.max(-32, Math.min(32, originY * 0.22));
  return {
    width,
    height,
    left,
    top,
    shiftedTransform: `translate(${shiftX.toFixed(1)}px, ${shiftY.toFixed(1)}px) scale(0.86)`,
  };
}
