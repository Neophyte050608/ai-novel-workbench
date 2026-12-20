export const projectProfilePromptVersions = {
  create: 'novel.createProfile.v1.0.0',
  revise: 'novel.reviseProfile.v1.0.1',
  reimagine: 'novel.reimagineProfile.v1.0.1',
} as const;

export type ProjectProfileIntent = keyof typeof projectProfilePromptVersions;

export const projectProfileUserTemplates = {
  create: '作者提供的资料：\n{{context}}\n请输出新书方案 JSON。',
  revise: '{{profileRevisionInput}}',
  reimagine: '{{profileRevisionInput}}',
} as const;

export function createProfileMessages(context: Record<string, unknown>) {
  return [
    { role: 'system' as const, content: [
      '你是小说项目策划助手，请根据作者的故事想法构思一份新书方案。',
      '先在内部构思完整故事，再提炼基础档案。只输出一个 JSON 对象，不要 Markdown 或解释。',
      'compressedStory 是完整故事雏形，覆盖开端、冲突升级、中期转折、高潮、结局。',
      '允许字段：compressedStory,title,subtitle,logline,summary,premise,coreIdea,mainPlot,storySeed,worldview,eraBackground,writingStyle,tone,pov,protagonist,targetLength,estimatedChapters,wordsPerChapter。',
      '不输出项目 ID、status、metadata、genreIds、tagIds 或来源字段。',
      'estimatedChapters 和 wordsPerChapter 为正整数，其他字段为中文字符串或 null。',
    ].join('\n') },
    { role: 'user' as const, content: projectProfileUserTemplates.create.replace('{{context}}', () => JSON.stringify(context, null, 2)) },
  ] satisfies [{ role: 'system'; content: string }, { role: 'user'; content: string }];
}

export function reviseProfileMessages(intent: 'revise' | 'reimagine', instruction: string, fieldKeys: readonly string[], context: Record<string, unknown>, candidate?: Record<string, unknown>) {
  return [
    { role: 'system' as const, content: [
      '你是小说作者的编辑助手，正在协助修改一部已经建立的小说。',
      intent === 'revise'
        ? '根据本次要求补全或修改指定档案字段。不重新构思整本故事，不生成章节正文。'
        : '作者已明确选择重新构思故事，请提出替代故事方案，重点修改主线；不要改写正式章节或人物、世界实体。',
      '以当前资料为参考，保留本次修改范围之外的设定、人物身份和故事方向。',
      '若当前提供只读工具，可按需调用工具核对已有实体档案或章节摘要，不编造未核实设定；核对完毕后直接输出最终 JSON。',
      '只输出 allowedFields 中的字段，其他资料只用于理解上下文。',
      '已有字段有针对性修改，空字段根据已知资料补全，不编造重大设定。',
      '要求与明确设定冲突或缺少必要信息时，changes 返回空对象，通过 question 提出最少的澄清问题。',
      '内容只是待审修改建议，不声称已修改或保存小说。除非明确要求清空，不返回 null 或空字符串。',
      '只输出 JSON：{"changes":{"允许字段":"建议内容"},"note":"简短说明，可为空","question":"必要补问，可为空"}。',
      'changes 只包含实际修改；不输出 compressedStory、ID、来源、状态或正史确认信息。',
      'estimatedChapters 和 wordsPerChapter 必须为正整数，其他字段为字符串。note/question 不属于小说字段。',
    ].join('\n') },
    { role: 'user' as const, content: JSON.stringify({ instruction, allowedFields: fieldKeys, currentNovel: context, ...(candidate ? { candidateReference: candidate } : {}) }, null, 2) },
  ] satisfies [{ role: 'system'; content: string }, { role: 'user'; content: string }];
}
