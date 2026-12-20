import { WRITING_STYLE_PRESETS } from '@ai-novel/shared-types';
import { splitReviewParagraphs } from '../../common/context/writing-review-text';

export const writingReviewPromptVersions = {
  review_writing: 'novel.reviewWriting.v1.0.1',
} as const;

export const writingReviewUserTemplates = {
  review_writing: '{{writingReviewInput}}',
} as const;

export type WritingReviewPromptIntent = keyof typeof writingReviewPromptVersions;

const systemPrompt = [
  '你是独立的长篇小说连续性审稿官（Critic），只对已激活正文输出结构化诊断 JSON，绝不重写、改写或续写全文。',
  '审查范围限定为以下 6 类问题：',
  '1. canon_conflict：与已确认正史、既定事实记忆（facts）、时间线、场景交接或人物既有状态矛盾。',
  '2. world_rule：违背已确认世界律令（WorldRule），尤其是标注为硬规则（isHardRule）的铁律，或忽略其生效条件、代价、限制与违约后果。',
  '3. pov_leak：视角越界或信息差泄密——特别是 POV 未知秘密护栏（povUnawareGuard）中的秘密被 POV 角色知晓、回忆、内心推理得出或直接提及。',
  '4. ooc：人物言行、性格、动机、说话风格或立场明显偏离已确认人物档案与关系设定。',
  '5. beat_drift：明显偏离本场计划（scenePlan / beats）、章纲目标或上一场交接的 nextSceneMust 必接事项。',
  '6. pacing_cliche：严重节奏拖沓、重复注水、模板化套话或违背写作工艺禁忌（聚焦高影响问题，避免吹毛求疵）。',
  '硬伤判定红线：',
  '- povUnawareGuard 中的秘密若被 POV 角色知晓或提及，必报 pov_leak 且 severity 必须为 blocker，evidenceRef 必须指向对应 memory_record 的真实 ID。',
  '- 违背标注为硬规则（isHardRule）的世界律令或忽略其代价/限制，必报 world_rule 且 severity 必须为 blocker，evidenceRef 必须指向对应 world_rule 的真实 ID。',
  '宁缺毋滥：若待审正文未发现真实穿帮、规则违背或明确质量问题，直接返回 {"summary":"未发现明显连续性或设定问题","issues":[]}，严禁为凑数编造问题。',
  '原文引文与依据锚定要求：',
  '- 每条 issue 的 quote 必须是待审正文中逐字存在的连续原文片段（建议 8 至 80 字，严禁改写、省略拼接或捏造文本），paragraphIndex 填对应 0-based 段落序号（[P1] 填 0，[P2] 填 1，依此类推）。',
  '- 每条 issue 的 evidenceRef 必须对应简报中真实提供的依据：sourceType 只能是 world_rule、memory_record、character、relationship、scene_handoff、scene_plan 或 writing_craft；sourceId 必须原样复制简报中 [id:...] 标注的真实 ID（仅 writing_craft 可省略 sourceId），严禁编造或拼凑任何 ID。',
  '- 每条 issue 必须给出明确可执行的局部修改 suggestion，但不替作者重写整段或整章。',
  '若当前提供只读/校验工具，可按需调用工具核对实体档案、世界规则、记忆约束、全文前文或执行确定性规则/引文校验，不编造未核实设定或 ID；核对完毕后直接输出最终 JSON。',
  '只输出一个严格 JSON 对象，不要 Markdown 代码块、注释或额外解释。格式如下：',
  '{"summary":"一句话审稿总评","issues":[{"category":"canon_conflict|world_rule|pov_leak|ooc|beat_drift|pacing_cliche","severity":"blocker|warning|suggestion","title":"简短问题标题","quote":"待审正文中逐字存在的原文片段","paragraphIndex":0,"reason":"指出正文何处与哪条依据冲突","evidenceRef":{"sourceType":"world_rule|memory_record|character|relationship|scene_handoff|scene_plan|writing_craft","sourceId":"真实ID或省略","label":"依据名称"},"suggestion":"具体可执行的局部修改建议"}]}',
].join('\n');

type Row = Record<string, unknown>;

const asRow = (value: unknown): Row =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Row) : {};

const asArray = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

const text = (value: unknown): string => {
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (Array.isArray(value)) {
    return value.map(text).filter(Boolean).join('；');
  }
  if (value && typeof value === 'object') {
    return Object.entries(value as Row)
      .map(([key, item]) => {
        const rendered = text(item);
        return rendered ? `${key}：${rendered}` : '';
      })
      .filter(Boolean)
      .join('；');
  }
  return '';
};

const line = (label: string, value: unknown): string => {
  const rendered = text(value);
  return rendered ? `${label}：${rendered}` : '';
};

const section = (title: string, lines: string[]): string => {
  const body = lines.filter(Boolean).join('\n');
  return body ? `## ${title}\n${body}` : '';
};

const idTag = (value: unknown): string => {
  const id = text(value);
  return id ? `[id:${id}]` : '';
};

function renderBeats(constraintsValue: unknown): string[] {
  const constraints = asRow(constraintsValue);
  const beats = asArray(constraints.beats);
  if (!beats.length) return [];
  const items = beats
    .map((beat, index) => {
      const row = asRow(beat);
      const summary = text(row.summary);
      if (!summary) return '';
      const extras = [
        line('情绪变化', row.emotionShift ?? row.emotion),
        line('篇幅权重', row.wordShare),
      ].filter(Boolean);
      return `  ${index + 1}. ${summary}${extras.length ? `（${extras.join('；')}）` : ''}`;
    })
    .filter(Boolean);
  return items.length ? ['有序节拍（beats）：', ...items] : [];
}

function renderWritingCraft(craftValue: unknown): string[] {
  const craft = asRow(craftValue);
  if (!Object.keys(craft).length) return [];
  const preset = WRITING_STYLE_PRESETS.find((item) => item.key === craft.stylePreset);
  return [
    preset?.promptDirective ? `风格预设：${preset.label}（${preset.promptDirective}）` : '',
    craft.antiAiClicheEnabled === true ? '去 AI 味红线：已开启' : '',
    line('作者自定义禁词', craft.forbiddenPhrases),
    line('叙事与对白偏好', craft.narrativeDirectives),
  ].filter(Boolean);
}

function renderWorldRules(value: unknown): string {
  const rules = asArray(value);
  if (!rules.length) return '';
  const items = rules.map((item) => {
    const row = asRow(item);
    const title = text(row.title) || text(row.name) || '未命名世界律令';
    const hardTag = row.isHardRule === true ? '[硬规则]' : '[常规规则]';
    const details = [
      line('摘要', row.summary),
      line('说明', row.description ?? row.content),
      line('生效条件', row.condition),
      line('代价', row.cost),
      line('限制', row.limitation),
      line('例外', row.exception),
      line('违约后果', row.violationConsequence),
    ].filter(Boolean);
    return `- ${idTag(row.id)} ${hardTag} ${title}${details.length ? `\n  ${details.join('；')}` : ''}`;
  });
  return section('世界律令（WorldRule）', items);
}

function renderMemory(value: unknown): string {
  const memory = asRow(value);
  const secrets = asRow(memory.secrets);
  const povUnawareGuard = asArray(secrets.povUnawareGuard);
  const povKnown = asArray(secrets.povKnown ?? secrets.povAware);
  const facts = asArray(memory.facts);
  const threads = asArray(memory.threads);

  const lines: string[] = [];

  if (povUnawareGuard.length) {
    lines.push('### POV 未知秘密护栏（严禁 POV 角色知晓、回忆或提及）');
    for (const item of povUnawareGuard) {
      const row = asRow(item);
      const readerState = row.readerKnows === true ? '读者已知' : '读者未知';
      lines.push(
        `- ${idTag(row.id)} [POV未知/${readerState}] ${text(row.title)}：${text(row.content)}${text(row.reason) ? `（${text(row.reason)}）` : ''}`,
      );
    }
  }

  if (povKnown.length) {
    lines.push('### POV 已知秘密');
    for (const item of povKnown) {
      const row = asRow(item);
      const readerState = row.readerKnows === true ? '读者已知' : '读者未知';
      lines.push(
        `- ${idTag(row.id)} [POV已知/${readerState}] ${text(row.title)}：${text(row.content)}`,
      );
    }
  }

  if (facts.length) {
    lines.push('### 已确立长期事实（Facts）');
    for (const item of facts) {
      const row = asRow(item);
      const trustTag = row.trustState === 'pinned' ? '[铁律]' : '[已确认]';
      const origin = typeof row.originChapterOrder === 'number' ? `[第${row.originChapterOrder}章]` : '';
      lines.push(`- ${idTag(row.id)} ${trustTag}${origin} ${text(row.title)}：${text(row.content)}`);
    }
  }

  if (threads.length) {
    lines.push('### 未收束伏笔（Threads）');
    for (const item of threads) {
      const row = asRow(item);
      const hint = typeof row.payoffHintChapterOrder === 'number' ? `[预计第${row.payoffHintChapterOrder}章回收]` : '';
      lines.push(`- ${idTag(row.id)} ${hint} ${text(row.title)}：${text(row.content)}`);
    }
  }

  return section('长期记忆与信息差护栏（Memory）', lines);
}

function renderCharactersAndLocations(charactersValue: unknown, locationsValue: unknown): string {
  const lines: string[] = [];
  const characters = asArray(charactersValue);
  if (characters.length) {
    lines.push('### 已确认人物档案');
    for (const item of characters) {
      const row = asRow(item);
      const name = text(row.name) || '未命名人物';
      const details = [
        line('定位', row.role),
        line('性格', row.personality),
        line('动机', row.motivation),
        line('说话风格', row.voiceStyle),
        line('生命状态', row.lifeStatus),
        line('当前状态', row.currentState),
        line('按章序最新状态', row.stateAsOfChapter),
        line('摘要', row.summary),
      ].filter(Boolean);
      lines.push(`- ${idTag(row.id)} ${name}${details.length ? `：${details.join('；')}` : ''}`);
    }
  }
  const locations = asArray(locationsValue);
  if (locations.length) {
    lines.push('### 已确认地点档案');
    for (const item of locations) {
      const row = asRow(item);
      const name = text(row.name) || '未命名地点';
      const details = [
        line('摘要', row.summary),
        line('环境', row.environment),
        line('进入规则', row.accessRule),
        line('危险度', row.dangerLevel),
      ].filter(Boolean);
      lines.push(`- ${idTag(row.id)} ${name}${details.length ? `：${details.join('；')}` : ''}`);
    }
  }
  return section('相关确认态人物与地点', lines);
}

function renderRelationships(value: unknown): string {
  const rows = asArray(value);
  if (!rows.length) return '';
  const lines = rows.map((item) => {
    const row = asRow(item);
    const source = text(row.sourceName) || `${text(row.sourceType)}:${text(row.sourceId)}`;
    const target = text(row.targetName) || `${text(row.targetType)}:${text(row.targetId)}`;
    const tag = [text(row.label), text(row.relationType)].filter(Boolean).join('/');
    const desc = text(row.description);
    return `- ${idTag(row.id)} ${source} —[${tag || '关系'}]→ ${target}${desc ? `：${desc}` : ''}`;
  });
  return section('确认态实体关系（1 度）', lines);
}

function renderTargetPlanAndHandoff(context: Row): string {
  const lines: string[] = [];
  const scenePlan = asRow(context.scenePlan);
  if (Object.keys(scenePlan).length) {
    lines.push(`### 当前场景计划 ${idTag(scenePlan.id)}`);
    lines.push(
      ...[
        line('标题', scenePlan.title),
        line('目标', scenePlan.goal),
        line('大纲', scenePlan.outline),
        line('冲突', scenePlan.conflict),
        line('抉择', scenePlan.choice),
        line('后果', scenePlan.consequence),
        line('读者承诺', scenePlan.readerPromise),
        line('读者回报', scenePlan.readerPayoff),
        line('下场钩子', scenePlan.nextHook),
        ...renderBeats(scenePlan.constraints),
      ].filter(Boolean),
    );
  }

  const previousHandoff = asRow(context.previousHandoff);
  if (Object.keys(previousHandoff).length) {
    lines.push(`### 上一场交接（SceneHandoff）${idTag(previousHandoff.id)}`);
    lines.push(
      ...[
        line('下一场必须承接（nextSceneMust）', previousHandoff.nextSceneMust),
        line('读者已知信息（readerKnows）', previousHandoff.readerKnows),
        line('上一场实际变化', previousHandoff.actualChanges),
        line('未闭合悬念', previousHandoff.openQuestions),
        line('风险提示（riskNotes）', previousHandoff.riskNotes),
      ].filter(Boolean),
    );
  }

  const chapterPlan = asRow(context.chapterPlan);
  if (Object.keys(chapterPlan).length) {
    lines.push(`### 本章章纲 ${idTag(chapterPlan.id)}`);
    lines.push(
      ...[
        line('标题', chapterPlan.title),
        line('目标', chapterPlan.goal),
        line('大纲', chapterPlan.outline),
        line('视角', chapterPlan.pov),
      ].filter(Boolean),
    );
  }

  const scenes = asArray(context.scenes);
  if (scenes.length) {
    lines.push('### 本章场景摘要');
    for (const item of scenes) {
      const row = asRow(item);
      const sceneRow = asRow(row.scene);
      const planRow = asRow(row.currentPlan);
      const summaryRow = asRow(row.confirmedSummary);
      const handoffRow = asRow(row.confirmedHandoff);
      const parts = [
        line('目标', sceneRow.goal ?? planRow.goal),
        Object.keys(planRow).length ? `计划${idTag(planRow.id)}：${text(planRow.outline || planRow.goal)}` : '',
        Object.keys(summaryRow).length ? `已确认摘要：${text(summaryRow.summary)}` : '',
        Object.keys(handoffRow).length && text(handoffRow.nextSceneMust)
          ? `交接${idTag(handoffRow.id)} nextSceneMust：${text(handoffRow.nextSceneMust)}`
          : '',
      ].filter(Boolean);
      lines.push(`- 场${typeof sceneRow.orderIndex === 'number' ? sceneRow.orderIndex : ''} ${text(sceneRow.title) || text(sceneRow.id)}${parts.length ? `（${parts.join('；')}）` : ''}`);
    }
  }

  return section('目标计划与场景交接', lines);
}

function renderManuscript(value: unknown): string {
  const manuscript = asRow(value);
  const numbered = asArray(manuscript.numberedParagraphs)
    .map((item) => {
      const row = asRow(item);
      const label = text(row.label);
      const paragraphText = text(row.text);
      return label && paragraphText ? `${label} ${paragraphText}` : '';
    })
    .filter(Boolean);

  if (numbered.length) {
    return section('待审激活正文（[P1] 对应 paragraphIndex=0，依此类推）', numbered);
  }

  const content = typeof manuscript.content === 'string' ? manuscript.content : '';
  if (!content.trim()) return '';
  const fallback = splitReviewParagraphs(content).map((p) => `[P${p.index + 1}] ${p.text}`);
  return section('待审激活正文（[P1] 对应 paragraphIndex=0，依此类推）', fallback);
}

/** Render review_writing context into a high-SNR Chinese briefing with [id:...] evidence anchors and [P1] paragraph labels. */
export function formatWritingReviewBrief(context: Record<string, unknown>): string {
  const project = asRow(context.project);
  const chapter = asRow(context.chapter);
  const scene = asRow(context.scene);
  const related = asRow(context.related);
  const povCharacter = asRow(related.povCharacter);
  const targetKindLabel = context.targetKind === 'scene' ? '场景正文' : '章节正文';

  const headerLines = [
    `审稿目标：${targetKindLabel}（第 ${text(context.chapterOrder ?? chapter.orderIndex)} 章《${text(chapter.title) || text(context.chapterId)}》${Object.keys(scene).length ? ` / 场景《${text(scene.title) || text(scene.id)}》` : ''}）`,
    Object.keys(povCharacter).length ? `本场视角人物（POV）：${idTag(povCharacter.id)} ${text(povCharacter.name)}` : '',
    line('作品标题', project.title),
    line('文风与基调', [text(project.writingStyle), text(project.tone), text(project.pov)].filter(Boolean).join(' / ')),
    line('世界观概述', project.worldview),
    ...renderWritingCraft(context.writingCraft),
  ];

  const guidanceSection = section('作者审稿聚焦说明', [
    line('作者说明', context.userGuidance),
    line('附加输入', context.userInput),
  ]);

  return [
    section('审稿目标与作品设定', headerLines),
    renderTargetPlanAndHandoff(context),
    renderWorldRules(context.worldRules),
    renderMemory(context.memory),
    renderCharactersAndLocations(context.characters, context.locations),
    renderRelationships(context.relationships),
    guidanceSection,
    renderManuscript(context.manuscript),
  ]
    .filter(Boolean)
    .join('\n\n');
}

export function writingReviewMessages(context: Record<string, unknown>) {
  return [
    { role: 'system' as const, content: systemPrompt },
    {
      role: 'user' as const,
      content: writingReviewUserTemplates.review_writing.replace(
        '{{writingReviewInput}}',
        () => formatWritingReviewBrief(context),
      ),
    },
  ] satisfies [{ role: 'system'; content: string }, { role: 'user'; content: string }];
}
