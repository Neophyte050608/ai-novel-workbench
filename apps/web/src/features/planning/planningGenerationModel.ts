import { readPartialJson } from '../../shared/api/partialJson';
import type { GenerationSource } from '../../shared/ui/workbench/generationDisplay';
import type { PreviewField } from '../../shared/ui/workbench/StreamingPreview';
import type {
  ChapterPlanDraftItem,
  ChapterPlanDraftPayload,
  GeneratedDraft,
  VolumeDraftItem,
} from '../ai-drafts/types';

export type PlanningAiMode = 'volumes' | 'chapter_plans' | 'chapter_plan';

export function volumesStorageKey(projectId: string) {
  return `ai-novel:stream:planning-volumes:${projectId}`;
}

export function chapterPlansStorageKey(projectId: string, volumeId?: string | null) {
  return `ai-novel:stream:planning-chapter-plans:${projectId}:${volumeId || 'unassigned'}`;
}

export function chapterPlanStorageKey(projectId: string, planId: string) {
  return `ai-novel:stream:planning-chapter-plan:${projectId}:${planId}`;
}

function textValue(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function trimNullable(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

export function linesToConstraints(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.replace(/^[-*•·\d.、)\s]+/, '').trim())
    .filter(Boolean);
}

export function constraintsToLines(items: string[] | undefined): string {
  return (items ?? []).join('\n');
}

function normalizeConstraintsValue(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.map((item) => (typeof item === 'string' ? item.trim() : '')).filter(Boolean);
  }
  if (typeof value === 'string') return linesToConstraints(value);
  return [];
}

export function createEmptyVolumeDraftItem(): VolumeDraftItem {
  return { title: '', goal: '', summary: '' };
}

export function createEmptyChapterPlanDraftItem(): ChapterPlanDraftItem {
  return { title: '', goal: '', outline: '', pov: '', constraints: [] };
}

export function normalizeVolumesPayload(payload: unknown): VolumeDraftItem[] {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return [];
  const raw = (payload as Record<string, unknown>).volumes;
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object' && !Array.isArray(item)))
    .map((item) => ({
      title: textValue(item.title),
      goal: trimNullable(item.goal),
      summary: trimNullable(item.summary),
    }));
}

export function serializeVolumesPayload(items: VolumeDraftItem[]) {
  return {
    volumes: items.map((item) => ({
      title: item.title.trim(),
      goal: trimNullable(item.goal),
      summary: trimNullable(item.summary),
    })),
  };
}

export function normalizeChapterPlansPayload(payload: unknown): ChapterPlanDraftItem[] {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return [];
  const raw = (payload as Record<string, unknown>).plans;
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object' && !Array.isArray(item)))
    .map((item) => ({
      title: textValue(item.title),
      goal: trimNullable(item.goal),
      outline: trimNullable(item.outline),
      pov: trimNullable(item.pov),
      constraints: normalizeConstraintsValue(item.constraints),
    }));
}

export function serializeChapterPlansPayload(volumeId: string | null, items: ChapterPlanDraftItem[]) {
  return {
    volumeId,
    plans: items.map((item) => ({
      title: item.title.trim(),
      goal: trimNullable(item.goal),
      outline: trimNullable(item.outline),
      pov: trimNullable(item.pov),
      constraints: (item.constraints ?? []).map((entry) => entry.trim()).filter(Boolean),
    })),
  };
}

export function normalizeChapterPlanPayload(payload: unknown): ChapterPlanDraftPayload {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return { title: '', goal: '', outline: '', pov: '', constraints: [] };
  }
  const record = payload as Record<string, unknown>;
  return {
    title: textValue(record.title),
    goal: textValue(record.goal),
    outline: textValue(record.outline),
    pov: textValue(record.pov),
    constraints: normalizeConstraintsValue(record.constraints),
  };
}

export function serializeChapterPlanPayload(item: ChapterPlanDraftPayload) {
  return {
    title: trimNullable(item.title),
    goal: trimNullable(item.goal),
    outline: trimNullable(item.outline),
    pov: trimNullable(item.pov),
    constraints: (item.constraints ?? []).map((entry) => entry.trim()).filter(Boolean),
  };
}

export function volumesPreviewGroups(text: string): { title?: string; fields: PreviewField[] }[] {
  const parsed = readPartialJson(text);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return [];
  const volumes = (parsed as Record<string, unknown>).volumes;
  if (!Array.isArray(volumes)) return [];
  return volumes
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object' && !Array.isArray(item)))
    .map((item, index) => {
      const title = textValue(item.title).trim() || `第 ${index + 1} 卷`;
      const fields: PreviewField[] = [];
      const goal = textValue(item.goal).trim();
      const summary = textValue(item.summary).trim();
      if (goal) fields.push({ label: '分卷目标', value: goal });
      if (summary) fields.push({ label: '卷纲梗概', value: summary });
      return { title, fields };
    })
    .filter((group) => group.fields.length > 0 || Boolean(group.title));
}

export function chapterPlansPreviewGroups(text: string): { title?: string; fields: PreviewField[] }[] {
  const parsed = readPartialJson(text);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return [];
  const plans = (parsed as Record<string, unknown>).plans;
  if (!Array.isArray(plans)) return [];
  return plans
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object' && !Array.isArray(item)))
    .map((item, index) => {
      const title = textValue(item.title).trim() || `第 ${index + 1} 章`;
      const fields: PreviewField[] = [];
      const goal = textValue(item.goal).trim();
      const outline = textValue(item.outline).trim();
      const pov = textValue(item.pov).trim();
      const constraints = normalizeConstraintsValue(item.constraints);
      if (goal) fields.push({ label: '章节目标', value: goal });
      if (pov) fields.push({ label: 'POV / 视角', value: pov });
      if (outline) fields.push({ label: '章节大纲', value: outline });
      if (constraints.length > 0) fields.push({ label: '约束提醒', value: constraints.join('；') });
      return { title: `第 ${index + 1} 章 · ${title}`, fields };
    })
    .filter((group) => group.fields.length > 0 || Boolean(group.title));
}

export function chapterPlanPreviewGroups(text: string): { title?: string; fields: PreviewField[] }[] {
  const parsed = readPartialJson(text);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return [];
  const record = parsed as Record<string, unknown>;
  const fields: PreviewField[] = [];
  const title = textValue(record.title).trim();
  const goal = textValue(record.goal).trim();
  const pov = textValue(record.pov).trim();
  const outline = textValue(record.outline).trim();
  const constraints = normalizeConstraintsValue(record.constraints);
  if (title) fields.push({ label: '计划标题', value: title });
  if (goal) fields.push({ label: '章节目标', value: goal });
  if (pov) fields.push({ label: 'POV / 视角', value: pov });
  if (outline) fields.push({ label: '章节大纲', value: outline });
  if (constraints.length > 0) fields.push({ label: '约束提醒', value: constraints.join('；') });
  if (fields.length === 0) return [];
  return [{ title: title || '章节计划补写草案', fields }];
}

export function findPendingPlanningDraft(
  drafts: GeneratedDraft[],
  mode: PlanningAiMode,
  projectId: string,
  targetId?: string,
): GeneratedDraft | undefined {
  const resolvedTargetId = mode === 'volumes'
    ? projectId
    : mode === 'chapter_plans'
      ? (targetId || projectId)
      : targetId;
  if (!resolvedTargetId) return undefined;
  return drafts.find(
    (draft) => draft.status === 'pending' && draft.targetType === mode && draft.targetId === resolvedTargetId,
  );
}

export function buildPlanningGenerationSources(payload?: Record<string, unknown>): GenerationSource[] {
  if (!payload) return [];
  const sources: GenerationSource[] = [];
  const project = payload.project as Record<string, unknown> | undefined;
  if (project?.title) {
    sources.push({
      id: 'project',
      kind: '项目档案',
      name: String(project.title),
      note: textValue(project.logline || project.premise || project.mainPlot).slice(0, 80) || '已读取书名与主线设定',
    });
  }
  const volume = payload.volume as Record<string, unknown> | undefined;
  if (volume?.title) {
    sources.push({
      id: `volume:${textValue(volume.id) || 'current'}`,
      kind: '当前分卷',
      name: String(volume.title),
      note: textValue(volume.goal || volume.summary).slice(0, 80) || '已读取分卷目标',
    });
  }
  const existingVolumes = Array.isArray(payload.existingVolumes) ? payload.existingVolumes : Array.isArray(payload.allVolumes) ? payload.allVolumes : [];
  if (existingVolumes.length > 0) {
    sources.push({
      id: 'existing-volumes',
      kind: '已有分卷',
      name: `已建 ${existingVolumes.length} 卷`,
      note: '续排时将自然衔接并避免重复',
    });
  }
  const targetPlan = payload.targetPlan as Record<string, unknown> | undefined;
  if (targetPlan) {
    sources.push({
      id: `target-plan:${textValue(targetPlan.id) || 'current'}`,
      kind: '当前计划',
      name: textValue(targetPlan.title) || '未命名计划',
      note: textValue(targetPlan.goal || targetPlan.outline).slice(0, 80) || '将基于现有内容进行补写细化',
    });
  }
  const existingPlans = Array.isArray(payload.existingPlans)
    ? payload.existingPlans
    : Array.isArray(payload.siblingPlans)
      ? payload.siblingPlans
      : [];
  if (existingPlans.length > 0) {
    sources.push({
      id: 'existing-plans',
      kind: '同卷计划',
      name: `共 ${existingPlans.length} 条`,
      note: '用于保持前后因果承接',
    });
  }
  const previousSummaries = Array.isArray(payload.previousChapterSummaries) ? payload.previousChapterSummaries : [];
  if (previousSummaries.length > 0) {
    sources.push({
      id: 'previous-summaries',
      kind: '正史摘要',
      name: `最近 ${previousSummaries.length} 章已确认摘要`,
      note: '仅引用已确认章节摘要',
    });
  }
  const assets = payload.assets as Record<string, unknown> | undefined;
  if (assets) {
    const assetCount = Object.values(assets).reduce<number>((sum, value) => sum + (Array.isArray(value) ? value.length : 0), 0);
    if (assetCount > 0) {
      sources.push({
        id: 'confirmed-assets',
        kind: '已确认设定',
        name: `共 ${assetCount} 条设定资产`,
        note: '人物、地点、势力与世界规则设定',
      });
    }
  }
  return sources;
}
