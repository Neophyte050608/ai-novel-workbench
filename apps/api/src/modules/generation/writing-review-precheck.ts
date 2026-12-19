import type { WritingCraftConfig, WritingReviewIssue } from '@ai-novel/shared-types';
import {
  findParagraphIndex,
  locateQuoteInContent,
  splitReviewParagraphs,
  type QuoteLocation,
  type ReviewParagraph,
} from '../../common/context/writing-review-text';
import { ANTI_AI_CLICHE_PHRASES } from '../prompts/writing-craft.rules';

export { locateQuoteInContent, splitReviewParagraphs, type QuoteLocation, type ReviewParagraph };

export interface DeterministicWritingPrecheckInput {
  content: string;
  writingCraft?: Partial<WritingCraftConfig> | null;
  targetWordCount?: number | null;
}

const MAX_DETERMINISTIC_ISSUES = 20;
const MAX_SNIPPET_LENGTH = 80;
const WORD_COUNT_QUOTE_MAX_CHARS = 60;
const MIN_TARGET_WORD_COUNT = 200;
const WORD_COUNT_MIN_PERCENT = 55;
const WORD_COUNT_MAX_PERCENT = 165;

const SENTENCE_TERMINATORS = new Set(['。', '！', '？', '!', '?', '；', ';']);
const CLOSING_QUOTES = new Set(['”', '’', '」', '』', '"', '\'']);

const CLICHE_SUGGESTIONS: Record<(typeof ANTI_AI_CLICHE_PHRASES)[number], string> = {
  眼中闪过一丝不易察觉的: '删去“眼中闪过一丝不易察觉的”，改用可观察的目光变化、停顿或具体动作呈现人物反应。',
  空气仿佛凝固: '删去“空气仿佛凝固”，改用现场声响、呼吸停顿或人物具体动作呈现紧张感。',
  深吸一口气: '删去作为通用转场的“深吸一口气”，直接让人物接下来的具体行动承担情绪与节奏转折。',
  嘴角勾起一抹弧度: '删去“嘴角勾起一抹弧度”，根据人物真实意图写具体表情细节或对白反应。',
  心中涌起一股莫名的: '删去“心中涌起一股莫名的”，通过人物的具体选择、生理反应或行为呈现有来由的情绪。',
  殊不知: '删去全知旁白预告“殊不知”，保持当前视角与信息边界，不提前剧透后续变故。',
  命运的齿轮开始转动: '删去旁白预告“命运的齿轮开始转动”，落回当下场景的具体变化与人物处境。',
};

function isHighSurrogate(code: number): boolean {
  return code >= 0xd800 && code <= 0xdbff;
}

function isLowSurrogate(code: number): boolean {
  return code >= 0xdc00 && code <= 0xdfff;
}

function countOccurrences(content: string, phrase: string): number {
  if (!phrase) return 0;
  let count = 0;
  let cursor = 0;
  while (cursor <= content.length - phrase.length) {
    const found = content.indexOf(phrase, cursor);
    if (found === -1) break;
    count += 1;
    cursor = found + phrase.length;
  }
  return count;
}

function extractSentenceSnippet(
  content: string,
  paragraph: ReviewParagraph | undefined,
  matchStart: number,
  matchEnd: number,
): { quote: string; startOffset: number; endOffset: number } {
  if (!paragraph || matchStart < paragraph.startOffset || matchEnd > paragraph.endOffset) {
    return {
      quote: content.slice(matchStart, matchEnd),
      startOffset: matchStart,
      endOffset: matchEnd,
    };
  }

  let sentStart = paragraph.startOffset;
  for (let i = matchStart - 1; i >= paragraph.startOffset; i -= 1) {
    if (SENTENCE_TERMINATORS.has(content[i])) {
      sentStart = i + 1;
      break;
    }
  }
  while (sentStart < matchStart && CLOSING_QUOTES.has(content[sentStart])) {
    sentStart += 1;
  }

  let sentEnd = paragraph.endOffset;
  for (let i = matchEnd; i < paragraph.endOffset; i += 1) {
    if (SENTENCE_TERMINATORS.has(content[i])) {
      sentEnd = i + 1;
      break;
    }
  }
  while (sentEnd < paragraph.endOffset && CLOSING_QUOTES.has(content[sentEnd])) {
    sentEnd += 1;
  }

  let start = sentStart;
  let end = sentEnd;
  const matchLength = matchEnd - matchStart;
  if (end - start > MAX_SNIPPET_LENGTH) {
    if (matchLength >= MAX_SNIPPET_LENGTH) {
      start = matchStart;
      end = matchEnd;
    } else {
      const budget = MAX_SNIPPET_LENGTH - matchLength;
      const before = Math.floor(budget / 2);
      const after = budget - before;
      start = Math.max(sentStart, matchStart - before);
      end = Math.min(sentEnd, matchEnd + after);
      if (end - start < MAX_SNIPPET_LENGTH) {
        if (start === sentStart) {
          end = Math.min(sentEnd, start + MAX_SNIPPET_LENGTH);
        } else if (end === sentEnd) {
          start = Math.max(sentStart, end - MAX_SNIPPET_LENGTH);
        }
      }
      if (start > sentStart && isLowSurrogate(content.charCodeAt(start))) start -= 1;
      if (end < sentEnd && isHighSurrogate(content.charCodeAt(end - 1))) end += 1;
    }
  }

  while (start < matchStart && /\s/.test(content[start])) start += 1;
  while (end > matchEnd && /\s/.test(content[end - 1])) end -= 1;

  return {
    quote: content.slice(start, end),
    startOffset: start,
    endOffset: end,
  };
}

function slicePrefixCodePoints(text: string, maxChars: number): string {
  const chars = Array.from(text);
  return chars.length <= maxChars ? text : chars.slice(0, maxChars).join('');
}

function deduplicatePhrases(phrases: readonly string[] | undefined): string[] {
  if (!phrases?.length) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of phrases) {
    if (typeof raw !== 'string') continue;
    const phrase = raw.trim();
    if (!phrase || seen.has(phrase)) continue;
    seen.add(phrase);
    result.push(phrase);
  }
  return result;
}

/** Run zero-LLM deterministic checks for custom forbidden phrases, built-in AI cliches, and severe word-count drift. */
export function runDeterministicWritingPrecheck(
  input: DeterministicWritingPrecheckInput,
): WritingReviewIssue[] {
  const { content, writingCraft, targetWordCount } = input;
  const paragraphs = splitReviewParagraphs(content);
  if (paragraphs.length === 0) return [];

  const forbiddenIssues: WritingReviewIssue[] = [];
  const forbiddenPhrases = deduplicatePhrases(writingCraft?.forbiddenPhrases);
  const forbiddenSet = new Set(forbiddenPhrases);

  for (const phrase of forbiddenPhrases) {
    const matchStart = content.indexOf(phrase);
    if (matchStart === -1) continue;
    const matchEnd = matchStart + phrase.length;
    const paragraphIndex = findParagraphIndex(paragraphs, matchStart, matchEnd);
    const paragraph = paragraphIndex !== null ? paragraphs[paragraphIndex] : undefined;
    const snippet = extractSentenceSnippet(content, paragraph, matchStart, matchEnd);
    const occurrences = countOccurrences(content, phrase);

    forbiddenIssues.push({
      id: `det_forbidden_${forbiddenIssues.length + 1}`,
      category: 'pacing_cliche',
      severity: 'blocker',
      title: `命中自定义禁词「${phrase}」`,
      quote: snippet.quote,
      paragraphIndex,
      startOffset: snippet.startOffset,
      endOffset: snippet.endOffset,
      reason: `正文使用了作者自定义禁词「${phrase}」${occurrences > 1 ? `（全文共出现 ${occurrences} 次，此处为首次出现）` : ''}。`,
      evidenceRef: { sourceType: 'writing_craft', label: '作者自定义禁词表' },
      suggestion: `删除或改写禁用表达「${phrase}」，改用贴合当前情境与人物动作的具体描写。`,
      origin: 'deterministic',
    });
  }

  const clicheIssues: WritingReviewIssue[] = [];
  if (writingCraft?.antiAiClicheEnabled !== false) {
    for (const phrase of ANTI_AI_CLICHE_PHRASES) {
      if (forbiddenSet.has(phrase)) continue;
      const matchStart = content.indexOf(phrase);
      if (matchStart === -1) continue;
      const matchEnd = matchStart + phrase.length;
      const paragraphIndex = findParagraphIndex(paragraphs, matchStart, matchEnd);
      const paragraph = paragraphIndex !== null ? paragraphs[paragraphIndex] : undefined;
      const snippet = extractSentenceSnippet(content, paragraph, matchStart, matchEnd);
      const occurrences = countOccurrences(content, phrase);

      clicheIssues.push({
        id: `det_cliche_${clicheIssues.length + 1}`,
        category: 'pacing_cliche',
        severity: 'warning',
        title: `命中常见 AI 套话「${phrase}」`,
        quote: snippet.quote,
        paragraphIndex,
        startOffset: snippet.startOffset,
        endOffset: snippet.endOffset,
        reason: `正文出现了内置去 AI 味红线禁用的套话「${phrase}」${occurrences > 1 ? `（全文共出现 ${occurrences} 次，此处为首次出现）` : ''}。`,
        evidenceRef: { sourceType: 'writing_craft', label: '内置去 AI 味红线' },
        suggestion: CLICHE_SUGGESTIONS[phrase],
        origin: 'deterministic',
      });
    }
  }

  const wordCountIssues: WritingReviewIssue[] = [];
  if (
    typeof targetWordCount === 'number'
    && Number.isInteger(targetWordCount)
    && targetWordCount >= MIN_TARGET_WORD_COUNT
  ) {
    const actualWordCount = Array.from(content.replace(/\s/g, '')).length;
    const minWords = Math.ceil((targetWordCount * WORD_COUNT_MIN_PERCENT) / 100);
    const maxWords = Math.floor((targetWordCount * WORD_COUNT_MAX_PERCENT) / 100);
    if (actualWordCount * 100 < targetWordCount * WORD_COUNT_MIN_PERCENT) {
      const anchor = paragraphs[0];
      const quote = slicePrefixCodePoints(anchor.text, WORD_COUNT_QUOTE_MAX_CHARS);
      wordCountIssues.push({
        id: 'det_word_count',
        category: 'pacing_cliche',
        severity: 'suggestion',
        title: '正文字数明显偏短',
        quote,
        paragraphIndex: anchor.index,
        startOffset: anchor.startOffset,
        endOffset: anchor.startOffset + quote.length,
        reason: `当前正文非空白字数为 ${actualWordCount} 字，低于目标字数 ${targetWordCount} 字的 55%（约 ${minWords} 字），可能导致场景铺垫或冲突展开不足。`,
        evidenceRef: { sourceType: 'writing_craft', label: '目标字数控制' },
        suggestion: `围绕本场核心目标与冲突补充具体动作、对白交锋或感官细节，将篇幅扩充至接近目标字数（约 ${targetWordCount} 字）。`,
        origin: 'deterministic',
      });
    } else if (actualWordCount * 100 > targetWordCount * WORD_COUNT_MAX_PERCENT) {
      const anchor = paragraphs[paragraphs.length - 1];
      const quote = slicePrefixCodePoints(anchor.text, WORD_COUNT_QUOTE_MAX_CHARS);
      wordCountIssues.push({
        id: 'det_word_count',
        category: 'pacing_cliche',
        severity: 'suggestion',
        title: '正文字数明显偏长',
        quote,
        paragraphIndex: anchor.index,
        startOffset: anchor.startOffset,
        endOffset: anchor.startOffset + quote.length,
        reason: `当前正文非空白字数为 ${actualWordCount} 字，超过目标字数 ${targetWordCount} 字的 165%（约 ${maxWords} 字），可能存在铺垫冗长或节奏拖沓。`,
        evidenceRef: { sourceType: 'writing_craft', label: '目标字数控制' },
        suggestion: `精简重复描写与无效过渡，合并冗长段落，将篇幅收敛至接近目标字数（约 ${targetWordCount} 字）。`,
        origin: 'deterministic',
      });
    }
  }

  return [...forbiddenIssues, ...clicheIssues, ...wordCountIssues].slice(0, MAX_DETERMINISTIC_ISSUES);
}
