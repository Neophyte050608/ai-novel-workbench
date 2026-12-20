import { formatPlanningContextBrief } from './context-brief-formatter';

export const planningPromptVersions = {
  volumes: 'novel.generateVolumes.v1.0.1',
  chapter_plans: 'novel.generateChapterPlans.v1.0.1',
  chapter_plan: 'novel.generateChapterPlan.v1.0.1',
} as const;

export type PlanningPromptIntent = keyof typeof planningPromptVersions;

export const planningUserTemplates: Record<PlanningPromptIntent, string> = {
  volumes: '{{volumesInput}}',
  chapter_plans: '{{chapterPlansInput}}',
  chapter_plan: '{{chapterPlanInput}}',
};

export function volumesMessages(context: Record<string, unknown>) {
  return [
    {
      role: 'system' as const,
      content: [
        '你是长篇小说谋篇立卷策划助手，负责结合小说的核心立意、主线、世界观、题材标签与已确认资产，为作者规划清晰递进的分卷 / 故事单元方案。',
        '严格遵守已确认的项目档案（project）、已确认设定资产（assets）与前序已确认章节摘要（previousChapterSummaries），不得篡改既成正史。',
        '如果上下文中已有 existingVolumes，说明作者已经排好了前面的分卷；请顺着已有分卷的自然脉络往后续排新的分卷，避免重复已有分卷的主题或阶段高潮。',
        '按 request.count 产出对应数量的分卷（默认 3 卷，范围 1 到 6 卷）；每一卷都要有鲜明的卷名（title）、明确的阶段叙事目标与矛盾升级（goal），以及可读的卷纲梗概（summary），卷与卷之间因果递进、情绪有起伏。',
        '如果存在 adjustmentSource 与 request.feedback，请基于作者已编辑过的分卷草案按反馈修订，保留未被要求改动的合理分卷结构。',
        '带 candidate 标记的 selectedDrafts 仅作参考，不得当成已确认正史。',
        '若当前提供只读工具，可按需调用工具检索已确认实体档案、关系、长期记忆与历史章节摘要以保持连贯，不编造未核实设定；核对完毕后直接输出最终 JSON。',
        '只输出一个 JSON 对象，不要 Markdown 代码块、注释或额外解释。格式严格如下：',
        '{"volumes":[{"title":"分卷名称（如：第一卷 潮起青港）","goal":"本卷要达成的核心叙事目标、阶段矛盾与高潮落点","summary":"本卷主线推进、关键转折、人物成长与卷末悬念梗概"}]}',
      ].join('\n'),
    },
    {
      role: 'user' as const,
      content: planningUserTemplates.volumes.replace('{{volumesInput}}', () => formatPlanningContextBrief(context)),
    },
  ] satisfies [{ role: 'system'; content: string }, { role: 'user'; content: string }];
}

export function chapterPlansMessages(context: Record<string, unknown>) {
  return [
    {
      role: 'system' as const,
      content: [
        '你是长篇小说分章策划助手，负责把作者当前选定的分卷（或未分卷故事段落）拆解为先后衔接、节奏紧凑的章节计划（ChapterPlan）序列。',
        '严格遵守小说设定（project）、当前分卷目标与卷纲（volume）、全书分卷位置（allVolumes）、已确认设定资产（assets）与前序已确认章节摘要（previousChapterSummaries），不得篡改已确认正史。',
        '如果上下文中已有 existingPlans，说明当前分卷已有部分章节计划；请顺着已有章节计划往后继续拆解尚未覆盖的情节段落，保持因果衔接，不要重复已经安排过的章节。',
        '按 request.count 产出对应数量的章节计划（默认 5 章，范围 1 到 12 章），确保每章都有明确的推进目标（goal）、具体可执笔的情节大纲（outline），以及合理的叙事视角（pov，优先参考 characterDirectory 中已建档人物名）和连续性约束（constraints，如伏笔、不能提前暴露的信息、节奏要求等，可输出简洁中文字符串数组）。',
        '如果存在 adjustmentSource 与 request.feedback，请基于作者已编辑过的章节计划草案按反馈修改，保留未被要求改动的章节结构。',
        '带 candidate 标记的 selectedDrafts 仅作参考，不得当成已确认正史。',
        '若当前提供只读工具，可按需调用工具检索已确认实体档案、关系、长期记忆与历史章节摘要以保持连贯，不编造未核实设定；核对完毕后直接输出最终 JSON。',
        '只输出一个 JSON 对象，不要 Markdown 代码块、注释或额外解释。格式严格如下：',
        '{"plans":[{"title":"章节标题（简洁有画面感）","goal":"本章核心叙事目标与局势变化","outline":"本章起承转合的细化情节大纲与关键节点","pov":"主要视角人物名称（无固定视角可填 null）","constraints":["本章必须遵守的设定约束、连续性要求或伏笔提醒"]}]}',
      ].join('\n'),
    },
    {
      role: 'user' as const,
      content: planningUserTemplates.chapter_plans.replace('{{chapterPlansInput}}', () => formatPlanningContextBrief(context)),
    },
  ] satisfies [{ role: 'system'; content: string }, { role: 'user'; content: string }];
}

export function chapterPlanMessages(context: Record<string, unknown>) {
  return [
    {
      role: 'system' as const,
      content: [
        '你是长篇小说章纲细化助手，负责结合全书设定、所属分卷目标、同卷前后章节计划（siblingPlans）与前序已确认章节摘要，对当前选中的单个章节计划（targetPlan）进行补写、深化与打磨。',
        '严格尊重 targetPlan 既有的核心定位与在同卷中的承前启后位置：保留作者已经写好的有效思路，把空缺或单薄的字段（title / goal / outline / pov / constraints）补写扎实，让后续分场与执笔可直接落地。',
        '不得擅自越权篡改前后章节的既定主线，也不得违背已确认设定资产（assets）和前序正史（previousChapterSummaries）。',
        '如果存在 adjustmentSource 与 request.feedback，请基于作者编辑过的单章草案按反馈定向修改。',
        '带 candidate 标记的 selectedDrafts 仅作参考，不得当成已确认正史。',
        '若当前提供只读工具，可按需调用工具检索已确认实体档案、关系、长期记忆与历史章节摘要以保持连贯，不编造未核实设定；核对完毕后直接输出最终 JSON。',
        '只输出一个 JSON 对象，不要 Markdown 代码块、注释或额外解释。格式严格如下：',
        '{"title":"章节计划标题","goal":"本章核心叙事目标与推进结果","outline":"细化后的本章起承转合情节大纲与冲突节拍","pov":"主要视角人物名称（无固定视角可填 null）","constraints":["本章必须遵守的设定约束、连续性要求或伏笔提醒"]}',
      ].join('\n'),
    },
    {
      role: 'user' as const,
      content: planningUserTemplates.chapter_plan.replace('{{chapterPlanInput}}', () => formatPlanningContextBrief(context)),
    },
  ] satisfies [{ role: 'system'; content: string }, { role: 'user'; content: string }];
}
