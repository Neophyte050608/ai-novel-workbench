import type { BookSpiritWritingInput } from './bookSpiritBus';

/** This is author intent passed to an existing endpoint, not a core model prompt. */
export function writingInputForSelection(action: '润色' | '摘要', text: string, originalText: string): BookSpiritWritingInput | undefined {
  const selected = text.trim();
  const length = Array.from(selected).length;
  if (length < 4 || length > 800) return;
  return {
    instruction: action === '润色'
      ? `针对以下片段进行润色/改写：「${selected}」。保留其余情节与原文，生成候选正文供审阅。`
      : `围绕以下片段提炼摘要与线索：「${selected}」。结合全文核对，生成摘要草稿供审阅，不自动收录事实。`,
    originalText,
    ...(action === '润色' ? { writeMode: 'polish' as const } : {}),
  };
}
