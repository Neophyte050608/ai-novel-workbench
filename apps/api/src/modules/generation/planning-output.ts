import { BadRequestException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';

type RecordValue = Record<string, any>;
type Output = { payload: Prisma.InputJsonObject; textPreview: string; metadata: Prisma.InputJsonObject };

function parseJsonObject(text: string): RecordValue {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) {
    throw new BadRequestException('LLM output must be valid JSON');
  }
  try {
    const parsed = JSON.parse(text.slice(start, end + 1));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new BadRequestException('LLM output must be a JSON object');
    }
    return parsed as RecordValue;
  } catch (error) {
    if (error instanceof BadRequestException) throw error;
    throw new BadRequestException('LLM output must be valid JSON');
  }
}

function optionalText(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function requiredText(value: unknown, label: string): string {
  const trimmed = optionalText(value);
  if (!trimmed) throw new BadRequestException(`${label}不能为空`);
  return trimmed;
}

function normalizeConstraints(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value
      .map((item) => (typeof item === 'string' ? item.trim() : ''))
      .filter(Boolean);
  }
  if (typeof value === 'string') {
    return value
      .split(/\r?\n|；|;/)
      .map((item) => item.trim())
      .filter(Boolean);
  }
  return [];
}

export function parseVolumesOutput(text: string, context: RecordValue): Output {
  const parsed = parseJsonObject(text);
  if (!Array.isArray(parsed.volumes) || parsed.volumes.length === 0) {
    throw new BadRequestException('模型未生成有效的分卷方案，请重新生成');
  }
  if (parsed.volumes.length > 8) {
    throw new BadRequestException('单次排卷数量过多（最多 8 卷），请重试');
  }

  const volumes = parsed.volumes.map((raw, index) => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      throw new BadRequestException(`第 ${index + 1} 卷数据格式无效`);
    }
    const item = raw as RecordValue;
    const title = requiredText(item.title, `第 ${index + 1} 卷标题`);
    const goal = optionalText(item.goal);
    const summary = optionalText(item.summary);
    if (!goal && !summary) {
      throw new BadRequestException(`第 ${index + 1} 卷「${title}」缺少分卷目标或梗概说明`);
    }
    return { title, goal, summary };
  });

  const request = (context.request && typeof context.request === 'object' ? context.request : {}) as RecordValue;
  const previewNames = volumes.map((volume, index) => `${index + 1}. ${volume.title}`).join(' / ');
  const textPreview = `共规划 ${volumes.length} 卷：${previewNames}`.slice(0, 180);

  return {
    payload: { volumes } as unknown as Prisma.InputJsonObject,
    textPreview,
    metadata: {
      intent: 'volumes',
      schemaVersion: 1,
      count: typeof request.count === 'number' ? request.count : volumes.length,
      actualCount: volumes.length,
      instruction: typeof request.userGuidance === 'string' ? request.userGuidance : '',
    } as Prisma.InputJsonObject,
  };
}

export function parseChapterPlansOutput(text: string, context: RecordValue): Output {
  const parsed = parseJsonObject(text);
  const rawPlans = Array.isArray(parsed.plans)
    ? parsed.plans
    : Array.isArray(parsed.chapterPlans)
      ? parsed.chapterPlans
      : null;
  if (!rawPlans || rawPlans.length === 0) {
    throw new BadRequestException('模型未生成有效的章节计划列表，请重新生成');
  }
  if (rawPlans.length > 16) {
    throw new BadRequestException('单次拆章数量过多（最多 16 章），请重试');
  }

  const plans = rawPlans.map((raw, index) => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      throw new BadRequestException(`第 ${index + 1} 章计划格式无效`);
    }
    const item = raw as RecordValue;
    const title = requiredText(item.title, `第 ${index + 1} 章标题`);
    const goal = optionalText(item.goal);
    const outline = optionalText(item.outline);
    const pov = optionalText(item.pov);
    const constraints = normalizeConstraints(item.constraints);
    if (!goal && !outline) {
      throw new BadRequestException(`第 ${index + 1} 章「${title}」缺少章节目标或情节大纲`);
    }
    return {
      title,
      goal,
      outline,
      pov,
      constraints,
    };
  });

  const request = (context.request && typeof context.request === 'object' ? context.request : {}) as RecordValue;
  const volumeId = typeof request.volumeId === 'string' && request.volumeId.trim() ? request.volumeId.trim() : null;
  const previewNames = plans.map((plan, index) => `${index + 1}. ${plan.title}`).join(' / ');
  const textPreview = `共拆解 ${plans.length} 章计划：${previewNames}`.slice(0, 180);

  return {
    payload: { volumeId, plans } as unknown as Prisma.InputJsonObject,
    textPreview,
    metadata: {
      intent: 'chapter_plans',
      schemaVersion: 1,
      volumeId,
      count: typeof request.count === 'number' ? request.count : plans.length,
      actualCount: plans.length,
      instruction: typeof request.userGuidance === 'string' ? request.userGuidance : '',
    } as Prisma.InputJsonObject,
  };
}

export function parseChapterPlanOutput(text: string, context: RecordValue): Output {
  const parsed = parseJsonObject(text);
  const title = optionalText(parsed.title);
  const goal = optionalText(parsed.goal);
  const outline = optionalText(parsed.outline);
  const pov = optionalText(parsed.pov);
  const constraints = normalizeConstraints(parsed.constraints);
  if (!title && !goal && !outline) {
    throw new BadRequestException('补写结果至少需要包含标题、章节目标或情节大纲');
  }

  const request = (context.request && typeof context.request === 'object' ? context.request : {}) as RecordValue;
  const previewParts = [title, goal, outline].filter((item): item is string => Boolean(item));
  const textPreview = (previewParts.join(' · ') || 'AI 章节计划补写草案').slice(0, 180);

  return {
    payload: {
      title,
      goal,
      outline,
      pov,
      constraints,
    } as unknown as Prisma.InputJsonObject,
    textPreview,
    metadata: {
      intent: 'chapter_plan',
      schemaVersion: 1,
      planId: typeof request.planId === 'string' ? request.planId : null,
      volumeId: typeof request.volumeId === 'string' ? request.volumeId : null,
      instruction: typeof request.userGuidance === 'string' ? request.userGuidance : '',
    } as Prisma.InputJsonObject,
  };
}
