import type { BookSpiritSheetRect } from './bookSpiritBus';

export function resolveBookSpiritCoWritingPosition(
  sheet: BookSpiritSheetRect,
  size: { width: number; height: number },
  viewport: { width: number; height: number },
) {
  const margin = 12;
  return {
    x: Math.round(Math.max(margin, Math.min(viewport.width - size.width - margin, sheet.left + sheet.width - size.width))),
    y: Math.round(Math.max(margin, Math.min(viewport.height - size.height - margin, sheet.top + sheet.height - size.height + 8))),
  };
}
