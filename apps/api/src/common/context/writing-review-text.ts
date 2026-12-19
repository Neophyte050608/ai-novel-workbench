export interface ReviewParagraph {
  index: number;
  text: string;
  startOffset: number;
  endOffset: number;
}

export interface QuoteLocation {
  paragraphIndex: number;
  startOffset: number;
  endOffset: number;
}

const QUOTE_WRAPPER_PAIRS: ReadonlyArray<readonly [string, string]> = [
  ['“', '”'],
  ['「', '」'],
  ['『', '』'],
  ['"', '"'],
  ['‘', '’'],
  ['\'', '\''],
];
const EDGE_QUOTES_PATTERN = /^[“”「」『』"'‘’]+|[“”「」『』"'‘’]+$/g;

/** Split content on consecutive line breaks into non-empty paragraphs with exact UTF-16 offsets. */
export function splitReviewParagraphs(content: string): ReviewParagraph[] {
  if (!content) return [];
  const paragraphs: ReviewParagraph[] = [];
  const linePattern = /[^\r\n]+/g;
  let match: RegExpExecArray | null;
  while ((match = linePattern.exec(content)) !== null) {
    const raw = match[0];
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const leadingWhitespace = raw.length - raw.trimStart().length;
    const startOffset = match.index + leadingWhitespace;
    const endOffset = startOffset + trimmed.length;
    paragraphs.push({
      index: paragraphs.length,
      text: trimmed,
      startOffset,
      endOffset,
    });
  }
  return paragraphs;
}

export function findParagraphIndex(
  paragraphs: readonly ReviewParagraph[],
  startOffset: number,
  endOffset: number,
): number | null {
  for (const paragraph of paragraphs) {
    if (paragraph.startOffset <= startOffset && endOffset <= paragraph.endOffset) {
      return paragraph.index;
    }
  }
  for (const paragraph of paragraphs) {
    if (paragraph.endOffset > startOffset && paragraph.startOffset < endOffset) {
      return paragraph.index;
    }
  }
  return null;
}

function stripOuterMatchingQuotes(text: string): string {
  let current = text.trim();
  let changed = true;
  while (changed && current.length >= 2) {
    changed = false;
    for (const [open, close] of QUOTE_WRAPPER_PAIRS) {
      if (current.startsWith(open) && current.endsWith(close)) {
        current = current.slice(open.length, current.length - close.length).trim();
        changed = true;
        break;
      }
    }
  }
  return current;
}

/** Locate quote in content via exact match first, falling back to trimmed / unquoted exact match. */
export function locateQuoteInContent(content: string, quote: string): QuoteLocation | null {
  if (!content || !quote || !quote.trim()) return null;
  const paragraphs = splitReviewParagraphs(content);
  if (paragraphs.length === 0) return null;

  const candidates: string[] = [];
  const addCandidate = (candidate: string) => {
    if (candidate && !candidates.includes(candidate)) {
      candidates.push(candidate);
    }
  };

  addCandidate(quote);
  const trimmed = quote.trim();
  addCandidate(trimmed);
  const unquoted = stripOuterMatchingQuotes(trimmed);
  addCandidate(unquoted);
  const looseUnquoted = unquoted.replace(EDGE_QUOTES_PATTERN, '').trim();
  addCandidate(looseUnquoted);

  for (const candidate of candidates) {
    const startOffset = content.indexOf(candidate);
    if (startOffset === -1) continue;
    const endOffset = startOffset + candidate.length;
    const paragraphIndex = findParagraphIndex(paragraphs, startOffset, endOffset);
    if (paragraphIndex !== null) {
      return { paragraphIndex, startOffset, endOffset };
    }
  }
  return null;
}
