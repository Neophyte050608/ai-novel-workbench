import type { BookSpiritCommand } from './bookSpiritBus';

export type SpiritDropKind = 'dossier-field' | 'chapter-body' | 'scene-body' | 'planning-volume' | 'planning-plan' | 'entity' | 'preparation-card';
export type SpiritDropTarget = { element: HTMLElement; label: string; command: BookSpiritCommand };
export const SPIRIT_DROP_SELECTOR = '[data-spirit-drop-target="true"]';

export function spiritDropAttributes(projectId: string, kind: SpiritDropKind, label: string, command: BookSpiritCommand) {
  return {
    'data-spirit-drop-target': 'true',
    'data-spirit-drop-project': projectId,
    'data-spirit-drop-kind': kind,
    'data-spirit-drop-label': label,
    'data-spirit-drop-payload': JSON.stringify(command),
  };
}

function validCommand(kind: string, value: unknown): value is BookSpiritCommand {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const c = value as Record<string, unknown>;
  const id = (key: string) => typeof c[key] === 'string' && Boolean((c[key] as string).trim());
  if (kind === 'preparation-card') return c.section === 'preparation' && c.action === 'story-draft' && id('draftId');
  if (kind === 'dossier-field') return c.section === 'info' && c.action === 'dossier-field' && id('fieldKey');
  if (kind === 'entity') return ['characters', 'locations'].includes(String(c.section)) && c.action === 'entity-complete' && id('targetId');
  if (kind === 'planning-volume' || kind === 'planning-plan') return c.section === 'planning' && c.action === 'planning-ai'
    && (kind === 'planning-plan' ? c.mode === 'chapter_plan' && id('planId') : c.mode === 'chapter_plans' && id('volumeId'));
  if (kind === 'chapter-body' || kind === 'scene-body') return c.section === 'chapters' && c.action === 'chapter-ai'
    && c.mode === (kind === 'chapter-body' ? 'chapter_version' : 'scene_version') && id('chapterId')
    && (kind !== 'scene-body' || id('sceneId')) && ['draft', 'polish', 'rewrite'].includes(String(c.writeMode));
  return false;
}

export function parseSpiritDropTarget(element: HTMLElement, projectId: string): SpiritDropTarget | undefined {
  if (!element.isConnected || !element.matches(SPIRIT_DROP_SELECTOR)
    || element.dataset.spiritDropProject !== projectId
    || element.closest('[hidden], [inert], [aria-disabled="true"], [aria-busy="true"]')
    || element.querySelector('[aria-busy="true"]')) return;
  try {
    const command: unknown = JSON.parse(element.dataset.spiritDropPayload ?? '');
    const label = element.dataset.spiritDropLabel?.trim();
    if (label && validCommand(element.dataset.spiritDropKind ?? '', command)) return { element, label, command };
  } catch { /* A removed or malformed declaration is not an actionable target. */ }
}

/** Inspect the first visible surface, excluding the floating companion, without clicking through overlays. */
export function detectSpiritDropTarget(elements: Element[], projectId: string, excluded?: HTMLElement): SpiritDropTarget | undefined {
  for (const element of elements) {
    if (excluded?.contains(element)) continue;
    if (element === document.body || element === document.documentElement) continue;
    const target = element.closest<HTMLElement>(SPIRIT_DROP_SELECTOR);
    return target ? parseSpiritDropTarget(target, projectId) : undefined;
  }
}

export function spiritDropTargetAtPoint(x: number, y: number, projectId: string, excluded?: HTMLElement) {
  return detectSpiritDropTarget(document.elementsFromPoint?.(x, y) ?? [], projectId, excluded);
}
