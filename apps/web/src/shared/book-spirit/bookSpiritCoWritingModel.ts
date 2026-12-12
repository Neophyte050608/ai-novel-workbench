import type { BookSpiritSheetRect } from './bookSpiritBus';

const VIEWPORT_MARGIN = 12;
const SHEET_GAP = 12;

export function resolveBookSpiritCoWritingSize(
  sheet: BookSpiritSheetRect,
  baseSize: { width: number; height: number; scale: number },
  viewport: { width: number; height: number },
) {
  if (viewport.width < 600) return { width: 84, height: 104, scale: 84 / 184 };
  const rightGutter = viewport.width - (sheet.left + sheet.width) - SHEET_GAP - VIEWPORT_MARGIN;
  if (rightGutter >= baseSize.width) return baseSize;
  if (rightGutter >= 104) {
    const width = Math.floor(rightGutter);
    const scale = width / 184;
    return { width, height: Math.round(228 * scale), scale };
  }
  return { width: 88, height: 109, scale: 88 / 184 };
}

export function resolveBookSpiritCoWritingPosition(
  sheet: BookSpiritSheetRect,
  size: { width: number; height: number },
  viewport: { width: number; height: number },
) {
  const outsideRightX = sheet.left + sheet.width + SHEET_GAP;
  const fitsOutsideRight = outsideRightX + size.width <= viewport.width - VIEWPORT_MARGIN;
  const preferredX = fitsOutsideRight
    ? outsideRightX
    : viewport.width - size.width - VIEWPORT_MARGIN;
  const preferredY = sheet.top + sheet.height - size.height + 8;
  return {
    x: Math.round(Math.max(VIEWPORT_MARGIN, Math.min(viewport.width - size.width - VIEWPORT_MARGIN, preferredX))),
    y: Math.round(Math.max(VIEWPORT_MARGIN, Math.min(viewport.height - size.height - VIEWPORT_MARGIN, preferredY))),
  };
}
