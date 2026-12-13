export const WRITING_STYLE_PRESET_KEYS = Object.freeze([
  'none', 'restrained_cold', 'delicate_sketch', 'fast_webnovel', 'dialogue_driven',
] as const);
export type WritingStylePresetKey = (typeof WRITING_STYLE_PRESET_KEYS)[number];

export type WritingStyleExemplar = {
  id: string;
  title: string;
  excerpt: string;
  note?: string;
};

export type WritingCraftConfig = {
  styleExemplars: WritingStyleExemplar[];
  antiAiClicheEnabled: boolean;
  forbiddenPhrases: string[];
  narrativeDirectives?: string | null;
  stylePreset?: WritingStylePresetKey;
};

export const WRITING_STYLE_PRESETS = Object.freeze(([
  {
    key: 'none', label: '不使用预设', summary: '沿用作者范文与叙事偏好。',
    promptDirective: '',
  },
  {
    key: 'restrained_cold', label: '克制冷峻', summary: '短句、留白，以动作呈现情绪。',
    promptDirective: '用准确短句与具体动作呈现冲突，压低感叹和情绪形容，关键处留白；不替人物解释感受。',
  },
  {
    key: 'delicate_sketch', label: '细腻白描', summary: '用可感知的细节描摹人物与环境。',
    promptDirective: '选择与人物处境有关的声音、触感和细小动作，用白描呈现变化；避免堆砌修饰与泛泛抒情。',
  },
  {
    key: 'fast_webnovel', label: '网文快节奏', summary: '目标清晰，冲突推进及时。',
    promptDirective: '尽快交代本场目标，让行动遇到阻力并付出代价；压缩重复铺垫，段落紧凑，转折由因果推动。',
  },
  {
    key: 'dialogue_driven', label: '对话驱动', summary: '让对白中的试探与交锋推动情节。',
    promptDirective: '以有目的的对白推进冲突，让人物通过试探、回避和反驳暴露立场；穿插必要动作，避免对白讲解设定。',
  },
] satisfies { key: WritingStylePresetKey; label: string; summary: string; promptDirective: string }[])
  .map((preset) => Object.freeze(preset)));

export const DEFAULT_WRITING_CRAFT_CONFIG = Object.freeze({
  styleExemplars: Object.freeze([] as WritingStyleExemplar[]),
  antiAiClicheEnabled: true,
  forbiddenPhrases: Object.freeze([] as string[]),
  stylePreset: 'none' as const,
});

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function characterCount(value: string, ignoreWhitespace = false) {
  return Array.from(ignoreWhitespace ? value.replace(/\s/g, '') : value.trim()).length;
}

/** Missing config uses defaults; explicit field type errors return issues before normalization. */
export function validateWritingCraftConfig(raw: unknown): string[] {
  if (raw === undefined || raw === null) return [];
  if (!isRecord(raw)) return ['writingCraft must be an object'];
  const issues: string[] = [];
  if (raw.antiAiClicheEnabled !== undefined && typeof raw.antiAiClicheEnabled !== 'boolean') {
    issues.push('antiAiClicheEnabled must be a boolean');
  }
  if (raw.stylePreset !== undefined && !WRITING_STYLE_PRESET_KEYS.some((key) => key === raw.stylePreset)) {
    issues.push('stylePreset must be a valid writing style preset');
  }
  if (raw.styleExemplars !== undefined) {
    if (!Array.isArray(raw.styleExemplars)) issues.push('styleExemplars must be an array');
    else {
      if (raw.styleExemplars.length > 3) issues.push('styleExemplars must contain at most 3 entries');
      let total = 0;
      raw.styleExemplars.forEach((entry: unknown, index: number) => {
        if (!isRecord(entry)) {
          issues.push(`styleExemplars[${index}] must be an object`);
          return;
        }
        for (const field of ['id', 'title', 'excerpt']) {
          if (typeof entry[field] !== 'string' || !entry[field].trim()) {
            issues.push(`styleExemplars[${index}].${field} must be a non-empty string`);
          }
        }
        if (entry.note !== undefined && typeof entry.note !== 'string') {
          issues.push(`styleExemplars[${index}].note must be a string`);
        }
        if (typeof entry.excerpt === 'string') total += characterCount(entry.excerpt, true);
      });
      if (total > 3000) issues.push('styleExemplars excerpts must total at most 3000 non-whitespace characters');
    }
  }
  if (raw.forbiddenPhrases !== undefined) {
    if (!Array.isArray(raw.forbiddenPhrases)) issues.push('forbiddenPhrases must be an array');
    else {
      if (raw.forbiddenPhrases.length > 40) issues.push('forbiddenPhrases must contain at most 40 entries');
      raw.forbiddenPhrases.forEach((phrase: unknown, index: number) => {
        if (typeof phrase !== 'string' || !phrase.trim()) {
          issues.push(`forbiddenPhrases[${index}] must be a non-empty string`);
        } else if (characterCount(phrase) > 50) {
          issues.push(`forbiddenPhrases[${index}] must contain at most 50 characters`);
        }
      });
    }
  }
  if (raw.narrativeDirectives !== undefined && raw.narrativeDirectives !== null) {
    if (typeof raw.narrativeDirectives !== 'string') issues.push('narrativeDirectives must be a string or null');
    else if (characterCount(raw.narrativeDirectives) > 500) issues.push('narrativeDirectives must contain at most 500 characters');
  }
  return issues;
}

/** Trim outer whitespace, retain excerpt formatting, and allocate fresh lists and entries. */
export function normalizeWritingCraftConfig(raw: unknown): WritingCraftConfig {
  const issues = validateWritingCraftConfig(raw);
  if (issues.length) throw new TypeError(issues.join('; '));
  const config = (raw ?? {}) as Partial<WritingCraftConfig>;
  const narrativeDirectives = config.narrativeDirectives?.trim();
  return {
    styleExemplars: (config.styleExemplars ?? []).map((entry) => ({
      id: entry.id.trim(),
      title: entry.title.trim(),
      excerpt: entry.excerpt.trim(),
      ...(entry.note?.trim() ? { note: entry.note.trim() } : {}),
    })),
    antiAiClicheEnabled: config.antiAiClicheEnabled ?? true,
    forbiddenPhrases: (config.forbiddenPhrases ?? []).map((phrase) => phrase.trim()),
    stylePreset: config.stylePreset ?? 'none',
    ...(narrativeDirectives ? { narrativeDirectives } : {}),
  };
}
