import { BadRequestException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type { SceneRecapScope, ChapterVersionGenerationMode } from '@ai-novel/shared-types';
import { normalizeSceneBeats, validateSceneBeats } from '@ai-novel/shared-types';
export type { SceneRecapScope, ChapterVersionGenerationMode } from '@ai-novel/shared-types';

type RecordValue = Record<string, any>;
type Output = { payload: Prisma.InputJsonObject; textPreview: string; metadata: Prisma.InputJsonObject };

type DirectoryEntry = { id: string; name: string; aliases?: string[] };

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

function resolveDirectoryRef(
  rawId: unknown,
  rawName: unknown,
  directory: DirectoryEntry[],
): { id: string | null; name: string | null } {
  const idText = optionalText(rawId);
  const nameText = optionalText(rawName);
  if (idText) {
    const byId = directory.find((entry) => entry.id === idText);
    if (byId) return { id: byId.id, name: byId.name };
  }
  const candidateName = nameText ?? idText;
  if (candidateName) {
    const matches = directory.filter((entry) => entry.name === candidateName || (entry.aliases ?? []).includes(candidateName));
    if (matches.length === 1) return { id: matches[0].id, name: matches[0].name };
  }
  return { id: null, name: nameText };
}

export function parseChapterScenesOutput(text: string, context: RecordValue): Output {
  const parsed = parseJsonObject(text);
  if (!Array.isArray(parsed.scenes) || parsed.scenes.length === 0) {
    throw new BadRequestException('模型未生成有效的场景列表，请重新生成');
  }
  if (parsed.scenes.length > 8) {
    throw new BadRequestException('单次拆解场景数量过多（最多 8 场），请重试');
  }

  const characterDirectory = Array.isArray(context.characterDirectory)
    ? (context.characterDirectory as DirectoryEntry[])
    : [];
  const locationDirectory = Array.isArray(context.locationDirectory)
    ? (context.locationDirectory as DirectoryEntry[])
    : [];

  const scenes = parsed.scenes.map((raw, index) => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      throw new BadRequestException(`第 ${index + 1} 场数据格式无效`);
    }
    const item = raw as RecordValue;
    const title = requiredText(item.title, `第 ${index + 1} 场标题`);
    const goal = optionalText(item.goal);
    const storyTimeLabel = optionalText(item.storyTimeLabel);
    const outline = optionalText(item.outline);
    const conflict = optionalText(item.conflict);
    const choice = optionalText(item.choice);
    const consequence = optionalText(item.consequence);
    const readerPromise = optionalText(item.readerPromise);
    const readerPayoff = optionalText(item.readerPayoff);
    const nextHook = optionalText(item.nextHook);
    if (!goal && !outline && !conflict) {
      throw new BadRequestException(`第 ${index + 1} 场「${title}」缺少目标、大纲或冲突说明`);
    }
    const pov = resolveDirectoryRef(item.povCharacterId, item.povCharacterName, characterDirectory);
    const location = resolveDirectoryRef(item.primaryLocationId, item.primaryLocationName, locationDirectory);
    return {
      title,
      goal,
      storyTimeLabel,
      povCharacterId: pov.id,
      povCharacterName: pov.name,
      primaryLocationId: location.id,
      primaryLocationName: location.name,
      outline,
      conflict,
      choice,
      consequence,
      readerPromise,
      readerPayoff,
      nextHook,
    };
  });

  const request = (context.request && typeof context.request === 'object' ? context.request : {}) as RecordValue;
  const previewNames = scenes.map((scene, index) => `${index + 1}. ${scene.title}`).join(' / ');
  const textPreview = `共拆解 ${scenes.length} 场：${previewNames}`.slice(0, 180);

  return {
    payload: { scenes } as unknown as Prisma.InputJsonObject,
    textPreview,
    metadata: {
      intent: 'chapter_scenes',
      schemaVersion: 1,
      count: typeof request.count === 'number' ? request.count : scenes.length,
      actualCount: scenes.length,
      instruction: typeof request.userGuidance === 'string' ? request.userGuidance : '',
    } as Prisma.InputJsonObject,
  };
}

export function parseScenePlanOutput(text: string, context: RecordValue): Output {
  const parsed = parseJsonObject(text);
  const title = optionalText(parsed.title);
  const goal = optionalText(parsed.goal);
  const outline = optionalText(parsed.outline);
  const conflict = optionalText(parsed.conflict);
  const choice = optionalText(parsed.choice);
  const consequence = optionalText(parsed.consequence);
  const readerPromise = optionalText(parsed.readerPromise);
  const readerPayoff = optionalText(parsed.readerPayoff);
  const nextHook = optionalText(parsed.nextHook);

  if (!goal && !outline) {
    throw new BadRequestException('场景计划缺少目标或大纲内容，请重新生成');
  }

  const hasBeats = Object.prototype.hasOwnProperty.call(parsed, 'beats');
  if (hasBeats) {
    const issues = validateSceneBeats(parsed.beats);
    if (issues.length) throw new BadRequestException(issues.join('; '));
  }
  const request = (context.request && typeof context.request === 'object' ? context.request : {}) as RecordValue;
  const payload = {
    title,
    goal,
    outline,
    conflict,
    choice,
    consequence,
    readerPromise,
    readerPayoff,
    nextHook,
    ...(hasBeats ? { constraints: { beats: normalizeSceneBeats(parsed.beats).map((beat) => ({ ...beat })) } } : {}),
  };
  const preview = [title, goal ?? outline].filter(Boolean).join(' · ').slice(0, 180) || 'AI 场景计划草案';

  return {
    payload: payload as unknown as Prisma.InputJsonObject,
    textPreview: preview,
    metadata: {
      intent: 'scene_plan',
      schemaVersion: 1,
      instruction: typeof request.userGuidance === 'string' ? request.userGuidance : '',
    } as Prisma.InputJsonObject,
  };
}

function countSceneWords(text: string): number {
  return text.replace(/\s+/g, '').length;
}

export function parseProseWithOptionalSummary(
  text: string,
  defaultChangeSummary: string,
  minWords = 20,
): { content: string; changeSummary: string; wordCount: number } {
  let prose = text.trim();
  const fenced = prose.match(/^(`{3,})[^`\r\n]*\r?\n([\s\S]*?)\r?\n(`{3,})$/);
  if (fenced && fenced[3].length >= fenced[1].length) prose = fenced[2].trim();

  const marker = '<<<CHANGE_SUMMARY>>>';
  const markerIndex = prose.indexOf(marker);
  const content = (markerIndex === -1 ? prose : prose.slice(0, markerIndex)).trim();
  const changeSummary = markerIndex === -1
    ? defaultChangeSummary
    : prose.slice(markerIndex + marker.length).trim() || defaultChangeSummary;
  const wordCount = countSceneWords(content);
  if (wordCount < minWords) {
    throw new BadRequestException(`生成的正文过短（至少需要 ${minWords} 字），请重新生成`);
  }
  return { content, changeSummary, wordCount };
}

export function parseScenePartialEditOutput(text: string, context: RecordValue): Output {
  const selection = context.selection as RecordValue;
  const { content, changeSummary, wordCount } = parseProseWithOptionalSummary(
    text, 'AI 局部调整正文', selection.mode === 'condense_selection' ? 5 : 20,
  );
  return {
    payload: {
      partialEdit: true, mode: selection.mode, baseVersionId: selection.baseVersionId,
      startOffset: selection.startOffset, endOffset: selection.endOffset, originalText: selection.selectedText,
      replacementText: content, changeSummary, wordCount,
    },
    textPreview: content.replace(/\s+/g, ' ').slice(0, 180),
    metadata: { intent: 'scene_partial_edit', schemaVersion: 1, mode: selection.mode, wordCount },
  };
}

function normalizeStringList(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value
      .map((item) => (typeof item === 'string' ? item.trim() : ''))
      .filter((item) => item.length > 0);
  }
  if (typeof value === 'string') {
    return value
      .split(/\r?\n/)
      .map((line) => line.replace(/^\s*(?:[-*•]\s*|\d+[.)、]\s*)+/, '').trim())
      .filter((line) => line.length > 0);
  }
  return [];
}

export function parseSceneVersionOutput(text: string, context: RecordValue): Output {
  const request = (context.request && typeof context.request === 'object' ? context.request : {}) as RecordValue;
  const mode = typeof request.mode === 'string' ? request.mode : 'draft';
  const defaultChangeSummary = mode === 'polish'
    ? 'AI 润色当前正文'
    : mode === 'rewrite'
      ? 'AI 按要求定向改写正文'
      : 'AI 按场景计划起草正文';
  const { content, changeSummary, wordCount } = parseProseWithOptionalSummary(text, defaultChangeSummary);
  const currentVersion = context.currentVersion && typeof context.currentVersion === 'object'
    ? (context.currentVersion as RecordValue)
    : undefined;
  const basedOnVersionId = mode !== 'draft' && typeof currentVersion?.id === 'string' ? currentVersion.id : null;

  const payload = {
    content,
    wordCount,
    changeSummary,
    basedOnVersionId,
  };

  return {
    payload: payload as unknown as Prisma.InputJsonObject,
    textPreview: content.replace(/\s+/g, ' ').slice(0, 180),
    metadata: {
      intent: 'scene_version',
      schemaVersion: 1,
      mode,
      wordCount,
      targetWordCount: typeof request.targetWordCount === 'number' ? request.targetWordCount : null,
      basedOnVersionId,
      instruction: typeof request.userGuidance === 'string' ? request.userGuidance : '',
    } as Prisma.InputJsonObject,
  };
}


export function parseSceneRecapOutput(text: string, context: RecordValue, scope: SceneRecapScope = 'both'): Output[] {
  const parsed = parseJsonObject(text);
  const request = (context.request && typeof context.request === 'object' ? context.request : {}) as RecordValue;
  const currentVersion = context.currentVersion && typeof context.currentVersion === 'object'
    ? (context.currentVersion as RecordValue)
    : undefined;
  const nextScene = context.nextScene && typeof context.nextScene === 'object'
    ? (context.nextScene as RecordValue)
    : undefined;
  const sceneVersionId = typeof currentVersion?.id === 'string' ? currentVersion.id : null;
  const nextSceneId = typeof nextScene?.id === 'string' ? nextScene.id : null;
  const instruction = typeof request.userGuidance === 'string' ? request.userGuidance : '';
  const outputs: Output[] = [];

  if (scope === 'both' || scope === 'summary') {
    const rawSummary = parsed.summary && typeof parsed.summary === 'object' && !Array.isArray(parsed.summary)
      ? (parsed.summary as RecordValue)
      : scope === 'summary' && typeof parsed.summary === 'string'
        ? parsed
        : null;
    if (!rawSummary) {
      throw new BadRequestException('模型未返回有效的场景摘要结构，请重新提炼');
    }
    const summaryText = requiredText(rawSummary.summary, '场景摘要');
    const summaryPayload = {
      sceneVersionId,
      summary: summaryText,
      keyEvents: normalizeStringList(rawSummary.keyEvents),
      characterChanges: normalizeStringList(rawSummary.characterChanges),
      locationChanges: normalizeStringList(rawSummary.locationChanges),
      factionChanges: normalizeStringList(rawSummary.factionChanges),
      worldRuleChanges: normalizeStringList(rawSummary.worldRuleChanges),
      newFacts: normalizeStringList(rawSummary.newFacts),
      readerVisibleInfo: normalizeStringList(rawSummary.readerVisibleInfo),
    };
    outputs.push({
      payload: summaryPayload as unknown as Prisma.InputJsonObject,
      textPreview: summaryText.slice(0, 180),
      metadata: {
        intent: 'scene_recap',
        kind: 'scene_summary',
        scope,
        schemaVersion: 1,
        sceneVersionId,
        instruction,
      } as Prisma.InputJsonObject,
    });
  }

  if (scope === 'both' || scope === 'handoff') {
    const rawHandoff = parsed.handoff && typeof parsed.handoff === 'object' && !Array.isArray(parsed.handoff)
      ? (parsed.handoff as RecordValue)
      : scope === 'handoff'
        ? parsed
        : null;
    if (!rawHandoff) {
      throw new BadRequestException('模型未返回有效的场景交接结构，请重新提炼');
    }
    const readerKnows = normalizeStringList(rawHandoff.readerKnows);
    const actualChanges = normalizeStringList(rawHandoff.actualChanges);
    const openQuestions = normalizeStringList(rawHandoff.openQuestions);
    const promisesOpened = normalizeStringList(rawHandoff.promisesOpened);
    const promisesClosed = normalizeStringList(rawHandoff.promisesClosed);
    const nextSceneMust = normalizeStringList(rawHandoff.nextSceneMust);
    const riskNotes = normalizeStringList(rawHandoff.riskNotes);

    const totalItems = readerKnows.length + actualChanges.length + openQuestions.length
      + promisesOpened.length + promisesClosed.length + nextSceneMust.length + riskNotes.length;
    if (totalItems === 0) {
      throw new BadRequestException('场景交接草案为空，请重新提炼');
    }

    const previewItems = [
      nextSceneMust.length ? `下场必接：${nextSceneMust.join('；')}` : '',
      openQuestions.length ? `悬念：${openQuestions.join('；')}` : '',
      actualChanges.length ? `变化：${actualChanges.join('；')}` : '',
      readerKnows.length ? `读者已知：${readerKnows.join('；')}` : '',
    ].filter(Boolean);

    const handoffPayload = {
      sceneVersionId,
      nextSceneId,
      readerKnows,
      actualChanges,
      openQuestions,
      promisesOpened,
      promisesClosed,
      nextSceneMust,
      riskNotes,
    };
    outputs.push({
      payload: handoffPayload as unknown as Prisma.InputJsonObject,
      textPreview: (previewItems.join(' | ') || 'AI 场景交接草案').slice(0, 180),
      metadata: {
        intent: 'scene_recap',
        kind: 'scene_handoff',
        scope,
        schemaVersion: 1,
        sceneVersionId,
        nextSceneId,
        instruction,
      } as Prisma.InputJsonObject,
    });
  }

  return outputs;
}


export function parseChapterVersionOutput(text: string, context: RecordValue): Output {
  const request = (context.request && typeof context.request === 'object' ? context.request : {}) as RecordValue;
  const mode = (typeof request.mode === 'string' ? request.mode : 'transition') as ChapterVersionGenerationMode;
  const defaultChangeSummary = mode === 'transition'
    ? 'AI 顺滑场景过渡并统一本章文风'
    : mode === 'polish'
      ? 'AI 精修当前章节正文'
      : mode === 'rewrite'
        ? 'AI 按要求重写章节正文'
        : 'AI 按章纲与场景上下文起草章节正文';
  const { content, changeSummary, wordCount } = parseProseWithOptionalSummary(text, defaultChangeSummary);
  const currentVersion = context.currentVersion && typeof context.currentVersion === 'object'
    ? (context.currentVersion as RecordValue)
    : undefined;
  const basedOnVersionId = mode !== 'draft' && typeof currentVersion?.id === 'string' ? currentVersion.id : null;

  const payload = {
    content,
    wordCount,
    changeSummary,
    basedOnVersionId,
  };

  return {
    payload: payload as unknown as Prisma.InputJsonObject,
    textPreview: content.replace(/\s+/g, ' ').slice(0, 180),
    metadata: {
      intent: 'chapter_version',
      schemaVersion: 1,
      mode,
      wordCount,
      targetWordCount: typeof request.targetWordCount === 'number' ? request.targetWordCount : null,
      basedOnVersionId,
      instruction: typeof request.userGuidance === 'string' ? request.userGuidance : '',
    } as Prisma.InputJsonObject,
  };
}

export function parseChapterSummaryOutput(text: string, context: RecordValue): Output {
  const parsed = parseJsonObject(text);
  const summaryText = requiredText(parsed.summary, '章节摘要');
  const keyEvents = normalizeStringList(parsed.keyEvents);
  const characterChanges = normalizeStringList(parsed.characterChanges);
  const newFacts = normalizeStringList(parsed.newFacts);

  const request = (context.request && typeof context.request === 'object' ? context.request : {}) as RecordValue;
  const currentVersion = context.currentVersion && typeof context.currentVersion === 'object'
    ? (context.currentVersion as RecordValue)
    : undefined;
  const chapterVersionId = typeof currentVersion?.id === 'string' ? currentVersion.id : null;

  const payload = {
    chapterVersionId,
    summary: summaryText,
    keyEvents,
    characterChanges,
    newFacts,
  };

  return {
    payload: payload as unknown as Prisma.InputJsonObject,
    textPreview: summaryText.slice(0, 180),
    metadata: {
      intent: 'chapter_summary',
      schemaVersion: 1,
      chapterVersionId,
      instruction: typeof request.userGuidance === 'string' ? request.userGuidance : '',
    } as Prisma.InputJsonObject,
  };
}
