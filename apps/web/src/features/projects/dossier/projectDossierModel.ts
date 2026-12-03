import { t } from '../../../shared/i18n';
import { statusLabel, statusOptions } from '../../../shared/i18n/status';
import type { Project, UpdateProjectInput } from '../types';

type DossierField = { key: keyof Project & keyof UpdateProjectInput; label: string; long?: boolean; options?: { value: string; label: string }[] };
type DossierGroup = { title: string; fields: DossierField[] };
export type DossierTocItem = { key: string; label: string; filled: boolean; chars: number; target: 'banner' | 'field' };
export type DossierTocGroup = { title: string; filledCount: number; total: number; items: DossierTocItem[] };

const projectStatusOptions = statusOptions(['planning', 'active', 'paused', 'completed', 'archived'] as const);
const projectNullableFields = new Set(['subtitle', 'logline', 'summary', 'premise', 'coreIdea', 'mainPlot', 'intro', 'storySeed', 'worldview', 'eraBackground', 'targetLength', 'estimatedChapters', 'wordsPerChapter', 'writingStyle', 'tone', 'pov', 'protagonist']);
export const projectInfoGroups: DossierGroup[] = [
  {
    title: t('projects.detail.basicInfo'),
    fields: [
      { key: 'title', label: t('projects.creation.titleLabel') },
      { key: 'subtitle', label: t('projects.workspace.info.subtitle') },
      { key: 'status', label: t('projects.workspace.info.status'), options: projectStatusOptions },
      { key: 'logline', label: t('projects.workspace.info.logline'), long: true },
      { key: 'summary', label: t('projects.workspace.info.summary'), long: true },
    ],
  },
  {
    title: t('projects.workspace.info.creative'),
    fields: [
      { key: 'premise', label: t('projects.workspace.info.premise'), long: true },
      { key: 'coreIdea', label: t('projects.workspace.info.coreIdea'), long: true },
      { key: 'mainPlot', label: t('projects.workspace.info.mainPlot'), long: true },
      { key: 'intro', label: t('projects.workspace.info.intro'), long: true },
      { key: 'storySeed', label: t('projects.workspace.info.storySeed'), long: true },
      { key: 'worldview', label: t('projects.workspace.info.worldview'), long: true },
      { key: 'eraBackground', label: t('projects.workspace.info.eraBackground'), long: true },
    ],
  },
  {
    title: t('projects.workspace.info.styleAndLength'),
    fields: [
      { key: 'targetLength', label: t('projects.workspace.info.targetLength') },
      { key: 'estimatedChapters', label: t('projects.workspace.info.estimatedChapters') },
      { key: 'wordsPerChapter', label: t('projects.workspace.info.wordsPerChapter') },
      { key: 'language', label: t('projects.workspace.info.language') },
      { key: 'writingStyle', label: t('projects.detail.writingStyle'), long: true },
      { key: 'tone', label: t('projects.workspace.info.tone') },
      { key: 'pov', label: t('projects.workspace.info.pov') },
      { key: 'protagonist', label: t('projects.workspace.info.protagonist') },
    ],
  },
];

export type DossierItem = { key: DossierField['key']; label: string; value: Project[DossierField['key']]; long?: boolean };

function getProjectDossierItems(project: Project): DossierItem[] {
  return projectInfoGroups.flatMap((group) => group.fields.map((field) => ({ key: field.key, label: field.label, value: project[field.key], long: field.long })));
}

function hasDisplayValue(value: unknown) {
  if (value === undefined || value === null || value === '') return false;
  if (Array.isArray(value)) return value.length > 0;
  return true;
}

export function getDossierTocGroups(project: Project): DossierTocGroup[] {
  return projectInfoGroups.map((group) => {
    const items = group.fields.map((field) => {
      const value = project[field.key];
      const filled = hasDisplayValue(value);
      return {
        key: field.key,
        label: field.label,
        filled,
        chars: field.long && filled ? [...String(value)].length : 0,
        target: isDossierBannerKey(field.key) ? 'banner' : 'field',
      } satisfies DossierTocItem;
    });
    return {
      title: group.title,
      filledCount: items.filter((item) => item.filled).length,
      total: items.length,
      items,
    };
  });
}

export function getDossierCompleteness(project: Project): { filled: number; total: number } {
  return {
    filled: getDossierTocGroups(project).reduce((sum, group) => sum + group.filledCount, 0),
    total: 20,
  };
}

function isDossierBannerKey(key: string) {
  return key === 'title' || key === 'subtitle' || key === 'status' || key === 'language' || key === 'estimatedChapters' || key === 'wordsPerChapter';
}

export function getFilledProjectDossierItems(project: Project) {
  return getProjectDossierItems(project).filter((item) => hasDisplayValue(item.value));
}

export function getUnfilledProjectDossierItems(project: Project) {
  return getProjectDossierItems(project).filter((item) => !hasDisplayValue(item.value));
}

export function buildProjectUpdateInput(values: Record<string, unknown>): UpdateProjectInput {
  return projectInfoGroups.flatMap((group) => group.fields).reduce<Record<string, unknown>>((acc, field) => {
    const value = values[field.key];
    if (value === '' || value === undefined || value === null) {
      if (projectNullableFields.has(field.key)) acc[field.key] = null;
      return acc;
    }
    acc[field.key] = value;
    return acc;
  }, {}) as UpdateProjectInput;
}

/** Semantic density, never guessed from the current value's character count. */
export function partitionProjectDossierDisplay(items: DossierItem[]) {
  const headlineKeys = new Set(['title', 'subtitle']);
  const metadataKeys = new Set(['status', 'language', 'estimatedChapters', 'wordsPerChapter']);
  return {
    headline: items.filter(item => headlineKeys.has(item.key)),
    metadata: items.filter(item => metadataKeys.has(item.key)),
    narrative: items.filter(item => !headlineKeys.has(item.key) && !metadataKeys.has(item.key)),
  };
}

export function formatProjectDossierItem(item: DossierItem) {
  const value = String(item.value);
  if (item.key === 'status') return statusLabel(value, value);
  if (item.key === 'language') return ({ 'zh-CN': '简体中文', 'zh-TW': '繁体中文', en: '英语', 'en-US': '英语（美国）' } as Record<string, string>)[value] ?? value;
  return value;
}
