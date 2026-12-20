import type { AiToolName, AiToolSourceRef } from '@ai-novel/shared-types';
import type { AssetType } from './tool.types';

export const ASSET_TYPE_LABELS: Readonly<Record<AssetType, string>> = Object.freeze({
  character: '人物',
  location: '地点',
  faction: '势力',
  species: '物种',
  story_item: '道具',
  ability: '能力',
  world_rule: '世界规则',
  world_item: '世界设定',
});

export const ENTITY_TYPE_LABELS: Readonly<Record<string, string>> = Object.freeze({
  ...ASSET_TYPE_LABELS,
  chapter: '章节',
  scene: '场景',
  volume: '分卷',
  chapter_plan: '章节大纲',
  scene_plan: '场景计划',
  memory: '故事记忆',
  memory_record: '故事记忆',
  project: '项目',
});

export const CANON_STATUS_LABELS: Readonly<Record<string, string>> = Object.freeze({
  confirmed: '已确认',
  draft: '草稿',
  archived: '已归档',
});

export function getEntityTypeLabel(type: string): string {
  return ENTITY_TYPE_LABELS[type] ?? type;
}

export function formatEntityAnchor(type: string, name: string, id: string): string {
  const label = getEntityTypeLabel(type);
  const safeName = compactText(name, 40) || '未命名';
  return `[${label}:${safeName}#${id}]`;
}

export function compactText(value: string | null | undefined, maxChars?: number): string {
  if (!value) return '';
  const collapsed = value.replace(/\r\n/g, '\n').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  if (!maxChars || collapsed.length <= maxChars) return collapsed;
  return `${sliceUtf16Safe(collapsed, Math.max(1, maxChars - 1))}…`;
}

export function compactInline(value: string | null | undefined, maxChars?: number): string {
  if (!value) return '';
  const collapsed = value.replace(/\s+/g, ' ').trim();
  if (!maxChars || collapsed.length <= maxChars) return collapsed;
  return `${sliceUtf16Safe(collapsed, Math.max(1, maxChars - 1))}…`;
}

export function sliceUtf16Safe(text: string, maxLength: number): string {
  if (maxLength <= 0) return '';
  if (text.length <= maxLength) return text;
  let end = maxLength;
  const lastCode = text.charCodeAt(end - 1);
  // Avoid cutting in the middle of a UTF-16 surrogate pair
  if (lastCode >= 0xd800 && lastCode <= 0xdbff) {
    end -= 1;
  }
  return text.slice(0, Math.max(0, end));
}

export function formatBulletSection(title: string, lines: readonly string[]): string {
  const clean = lines.map((line) => line.trim()).filter(Boolean);
  if (clean.length === 0) return '';
  return `【${title}】\n${clean.map((line) => `- ${line}`).join('\n')}`;
}

export function joinBriefSections(sections: readonly string[]): string {
  return sections.map((section) => section.trim()).filter(Boolean).join('\n\n');
}

export function truncateToolBrief(
  content: string,
  maxChars: number,
  hint = '内容已按字符预算截断；请缩小查询范围、指定具体 ID 或分页读取。',
): { content: string; truncated: boolean } {
  const limit = Math.max(0, Math.floor(maxChars));
  if (limit === 0) {
    return { content: '', truncated: content.length > 0 };
  }
  if (content.length <= limit) {
    return { content, truncated: false };
  }
  const suffix = `\n[已截断：${hint}]`;
  if (suffix.length >= limit) {
    return { content: sliceUtf16Safe(content, limit), truncated: true };
  }
  const bodyLimit = limit - suffix.length;
  const cut = sliceUtf16Safe(content, bodyLimit).trimEnd();
  return {
    content: `${cut}${suffix}`,
    truncated: true,
  };
}

export function formatDuplicateCallPointer(
  toolName: AiToolName,
  summary: string,
): string {
  return `[已复用前文结果] ${toolName}（${compactInline(summary, 24)}）已在本次调研中查询过，请直接参考前文返回内容，勿重复调用。`;
}

export function formatAlreadyPushedPointer(ref: AiToolSourceRef): string {
  const anchor = formatEntityAnchor(ref.type, ref.label ?? ref.id, ref.id);
  return `[已在初始上下文中提供] ${anchor} 的完整简报已包含在首轮上下文内，请直接引用，无需重复拉取。`;
}
