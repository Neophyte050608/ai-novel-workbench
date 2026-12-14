import { WRITING_STYLE_PRESETS } from '@ai-novel/shared-types';
import { ANTI_AI_CLICHE_RULES } from './writing-craft.rules';

type Row = Record<string, unknown>;
const asRow = (value: unknown): Row => value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Row : {};
const present = (value: unknown) => value !== null && value !== undefined && (typeof value !== 'string' || value.trim().length > 0);
const join = (items: string[]) => items.filter(Boolean).join('\n');
const labels: Record<string, string> = {
  id: 'ID', title: '标题', name: '名称', aliases: '别名', subtitle: '副题', logline: '一句话故事',
  premise: '前提', coreIdea: '核心立意', mainPlot: '主线', storySeed: '故事种子', eraBackground: '时代背景',
  summary: '摘要', worldview: '世界观', writingStyle: '文风', tone: '基调', pov: '视角',
  targetLength: '全书篇幅', estimatedChapters: '预计章数', wordsPerChapter: '每章字数', language: '语言', protagonist: '主角',
  goal: '目标', outline: '大纲', orderIndex: '顺序', status: '状态', canonStatus: '确认状态',
  volumeId: '卷ID', chapterId: '章ID', sceneId: '场ID', chapterPlanId: '章纲ID', currentPlanId: '当前计划ID',
  nextSceneId: '下一场ID', plannedTitle: '拟题', isTarget: '当前目标', storyTimeLabel: '故事时间',
  povCharacterId: 'POV人物ID', povCharacterName: 'POV人物名称', primaryLocationId: '地点ID', primaryLocationName: '地点名称', conflict: '冲突', choice: '选择', consequence: '后果',
  readerPromise: '读者承诺', readerPayoff: '读者回报', nextHook: '下一钩子',
  personality: '性格', voiceStyle: '说话风格', motivation: '动机', currentState: '当前状态', state: '状态详情',
  background: '背景', appearance: '外貌', arc: '成长弧线', lifeStatus: '生命状态', relationshipMap: '关系描述',
  importance: '重要度', type: '类型', role: '角色定位', roleType: '角色类型', kind: '种类',
  description: '说明', content: '原文', environment: '环境', atmosphere: '氛围', accessRule: '进入规则',
  dangerLevel: '危险度', ideology: '理念', structure: '结构', resources: '资源', lifespan: '寿命', reproduction: '繁殖',
  socialStructure: '社会结构', origin: '起源', function: '作用', effect: '效果', cost: '代价', limitation: '限制',
  condition: '条件', exception: '例外', violationConsequence: '违约后果', isHardRule: '硬规则', isRevealed: '已揭示',
  owner: '所有者', location: '所在地点', progression: '进阶', masteryNotes: '掌握说明', countermeasure: '应对方法', visibility: '可见性',
  keyEvents: '关键事件', characterChanges: '人物变化', locationChanges: '地点变化', factionChanges: '势力变化',
  worldRuleChanges: '规则变化', newFacts: '新事实', readerVisibleInfo: '读者可见信息',
  readerKnows: '读者已知', actualChanges: '实际变化', openQuestions: '未解问题', promisesOpened: '新承诺',
  promisesClosed: '已兑现承诺', nextSceneMust: '下一场必须承接', riskNotes: '风险',
  source: '来源', changeSummary: '版本说明', wordCount: '字数', basedOnVersionId: '依据版本ID',
  evidence: '证据原文', reason: '召回理由', trustState: '可信状态', originChapterOrder: '来源章序', payoffHintChapterOrder: '回收章序',
  targetType: '目标类型', targetId: '目标ID', draftType: '草稿类型', textPreview: '预览', candidate: '候选标记',
  roundId: '轮次ID', sourceTaskId: '来源任务ID', mode: '模式', count: '数量', scope: '范围', purpose: '用途',
  targetWordCount: '目标字数', userInput: '作者输入', userGuidance: '作者指导', feedback: '反馈', planId: '计划ID',
  beforeContext: '选区前锚点', selectedText: '选中文字', afterContext: '选区后锚点', direction: '方向',
  strength: '强度', startsAt: '开始时间', endsAt: '结束时间', excerpt: '范文', note: '说明', isPrimary: '主要题材',
  baseVersionId: '基准版本ID', startOffset: '起始偏移', endOffset: '结束偏移', fieldStatus: '字段判断',
  stateAsOfChapter: '按章序人物状态', sceneVersionId: '场景版本ID', chapterVersionId: '章节版本ID', crossChapter: '跨章',
};
const projectFields = 'id title subtitle logline premise coreIdea mainPlot storySeed eraBackground summary worldview writingStyle tone pov targetLength estimatedChapters wordsPerChapter language protagonist';
const positionFields = 'id volumeId chapterId sceneId chapterPlanId orderIndex title plannedTitle goal summary outline pov status canonStatus isTarget storyTimeLabel povCharacterId povCharacterName primaryLocationId primaryLocationName currentPlanId conflict choice consequence readerPromise readerPayoff nextHook';
const assetFields = 'id name title aliases type role roleType kind summary description content importance canonStatus personality motivation background appearance voiceStyle arc lifeStatus currentState state stateAsOfChapter relationshipMap environment atmosphere accessRule dangerLevel ideology goal structure resources lifespan reproduction socialStructure origin function effect cost limitation condition exception violationConsequence isHardRule isRevealed owner location progression masteryNotes countermeasure visibility';
const recapFields = 'id chapterId sceneId nextSceneId title summary keyEvents characterChanges locationChanges factionChanges worldRuleChanges newFacts readerVisibleInfo readerKnows actualChanges openQuestions promisesOpened promisesClosed nextSceneMust riskNotes canonStatus evidence';
const memoryFields = 'id title content evidence trustState reason originChapterOrder payoffHintChapterOrder readerKnows';
const requestFields = 'purpose mode scope count targetWordCount volumeId planId chapterId sceneId userInput userGuidance feedback';

/** Only local author-authored state/constraint bags use open keys; never dump the whole context. */
function text(value: unknown): string {
  if (!present(value)) return '';
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (Array.isArray(value)) return join(value.map(text));
  return Object.entries(asRow(value)).map(([key, item]) => {
    const rendered = text(item);
    return rendered ? `${labels[key] ?? key}：${rendered}` : '';
  }).filter(Boolean).join('；');
}

function line(label: string, value: unknown): string {
  const rendered = text(value);
  return rendered ? `${label}：${rendered}` : '';
}

function fields(value: unknown, keys: string): string {
  const row = asRow(value);
  return join([...new Set(keys.split(' '))].map((key) => line(labels[key] ?? key, row[key])));
}

function block(title: string, body: string): string { return body ? `${title}\n${body}` : ''; }
function list(value: unknown, render: (item: unknown) => string): string {
  return join((Array.isArray(value) ? value : present(value) ? [value] : []).map(render));
}

function record(value: unknown, keys: string): string {
  if (typeof value === 'string') return text(value);
  const row = asRow(value), body = fields(row, keys);
  return body ? `${row.stale === true ? '[陈旧来源，请核对当前正文]\n' : ''}${body}` : '';
}

function constraints(value: unknown): string {
  if (typeof value !== 'object' || Array.isArray(value) || !value) return line('约束', value);
  const { beats, ...rules } = asRow(value);
  const rendered = Array.isArray(beats) ? join(beats.map((beat, index) => {
    const row = asRow(beat), summary = text(row.summary);
    if (!summary) return '';
    return `${index + 1}. ${summary}${['id', 'orderIndex', 'emotionShift', 'emotion', 'wordShare']
      .map((key) => line(({ emotionShift: '情绪变化', emotion: '情绪变化', wordShare: '篇幅权重' } as Record<string, string>)[key] ?? labels[key], row[key]))
      .filter(Boolean).map((item) => `；${item}`).join('')}`;
  })) : '';
  return join([line('约束', rules), block('有序节拍（按给定顺序）', rendered)]);
}

function position(value: unknown, planned = false): string {
  const body = record(value, positionFields);
  return body ? join([planned ? '[计划，非既成事实]' : '', body, constraints(asRow(value).constraints)]) : '';
}

function craft(value: unknown): string {
  const row = asRow(value), preset = WRITING_STYLE_PRESETS.find((item) => item.key === row.stylePreset);
  return join([
    preset?.promptDirective ? `静态风格预设：${preset.label}\n${preset.promptDirective}` : '',
    row.antiAiClicheEnabled === true ? block('去 AI 味九条红线', ANTI_AI_CLICHE_RULES.join('\n')) : '',
    line('自定义禁词与禁忌', row.forbiddenPhrases), line('叙事与对白偏好', row.narrativeDirectives),
    list(row.styleExemplars, (item) => block('样章范文（原文）', fields(item, 'id title excerpt note'))),
  ]);
}

function relationship(value: unknown): string {
  const row = asRow(value);
  const endpoint = (side: string) => text(row[`${side}Name`]) || [text(row[`${side}Type`]), text(row[`${side}Id`])].filter(Boolean).join(':');
  const source = endpoint('source'), target = endpoint('target');
  if (!source || !target) return '';
  const tag = [text(row.label), text(row.relationType)].filter(Boolean).join('/');
  return join([
    `${source} —[${tag || '关系'}]→ ${target}${present(row.description) ? `：${text(row.description)}` : ''}`,
    fields(row, 'id direction strength importance startsAt endsAt'),
    line('端点ID', [row.sourceId, row.targetId].filter(present).join(' → ')),
  ]);
}

function sceneContext(value: unknown): string {
  const row = asRow(value);
  return join([
    block('场景定位', position(row.scene ?? row, true)),
    block('当前场景计划', position(row.currentPlan ?? row.scenePlan, true)),
    block('场景当前正文', fields(row.currentVersion, 'id source wordCount changeSummary content')),
    block('已确认场景摘要', record(row.confirmedSummary, recapFields)),
    block('已确认场景交接', record(row.confirmedHandoff, recapFields)),
  ]);
}

/** Known candidate shapes are reference material, even if their incoming candidate flag is false. */
function candidate(value: unknown): string {
  const row = asRow(value), payload = asRow(row.payload);
  return block('[候选草稿，非正史]', join([
    fields(row, 'id targetType targetId draftType status candidate roundId sourceTaskId textPreview'),
    record(payload, `${assetFields} ${positionFields} ${recapFields} changeSummary wordCount basedOnVersionId fieldStatus`),
    constraints(payload.constraints),
    list(payload.volumes, (item) => position(item, true)), list(payload.plans, (item) => position(item, true)),
    list(payload.scenes, (item) => position(item, true)),
    block('摘要草案', record(payload.summary, recapFields)), block('交接草案', record(payload.handoff, recapFields)),
    fields(row, 'content evidence'),
  ]));
}

function formatContext(context: Row): string {
  const assets = asRow(context.assets), related = asRow(context.related), continuity = asRow(context.continuity);
  const memory = asRow(context.memory), secrets = asRow(memory.secrets);
  const positioning = join([
    ...Object.entries({ volume: '当前分卷', chapter: '当前章节', chapterPlan: '当前章纲', targetPlan: '待细化章纲', linkedChapter: '关联章节' })
      .map(([key, label]) => block(label, position(context[key], key !== 'chapter' && key !== 'linkedChapter'))),
    ...Object.entries({ existingVolumes: '已有分卷', allVolumes: '全书分卷', existingChapterPlans: '已有章纲',
      existingPlans: '已有章节计划', otherVolumePlans: '其他卷章纲', siblingPlans: '同卷前后章纲' })
      .map(([key, label]) => block(label, list(context[key], (item) => position(item, true)))),
  ]);
  const scenes = join([
    block('本场定位', position(context.scene, true)), block('本场计划', position(context.scenePlan, true)),
    block('同章场景位置', list(context.chapterScenes, (item) => position(item, true))),
    block('已有场景（计划与已确认实绩分列）', list(context.existingScenes, sceneContext)),
    block('本章场景（计划与已确认实绩分列）', list(context.scenes, sceneContext)),
    block('下一场定位', position(context.nextScene, true)), block('下一场计划', position(context.nextScenePlan, true)),
  ]);
  const people = join([
    block('POV 人物', record(related.povCharacter, assetFields)),
    block('相关人物', list(assets.characters, (item) => record(item, assetFields))),
    block('人物状态', list(related.characters, (item) => record(item, assetFields))),
    block('一度关系', list(context.relationships, relationship)),
  ]);
  const world = join([
    block('主要地点', record(related.primaryLocation, assetFields)),
    ...Object.entries({ locations: '相关地点', factions: '势力', species: '物种', worldRules: '世界规则',
      worldItems: '世界物件', storyItems: '故事道具', abilities: '能力' })
      .map(([key, label]) => block(label, list(assets[key], (item) => record(item, assetFields)))),
  ]);
  const recaps = join([
    block('前场正文尾段（原文）', text(continuity.previousSceneTailText)),
    block('前场尾段来源', fields(continuity.previousSceneTailSource, 'chapterId sceneId sceneVersionId chapterVersionId crossChapter')),
    line('前场尾段缺失', continuity.previousSceneTailMissing),
    block('跨章交接', list(continuity.crossChapterHandoff, (item) => record(item, recapFields))),
    block('前卷摘要', list(continuity.earlierVolumeSummaries, (item) => record(item, `${recapFields} volumeId orderIndex`))),
    block('上一场交接', record(context.previousHandoff, recapFields)),
    block('前场交接', list(context.previousSceneHandoffs, (item) => record(item, recapFields))),
    block('前场已确认摘要', list(context.previousSceneSummaries, (item) => record(item, recapFields))),
    block('前章已确认摘要', list(context.previousChapterSummaries, (item) => record(item, recapFields))),
    block('本章已有摘要', record(context.currentChapterSummary, recapFields)),
    block('已确认场景摘要', list(context.confirmedSceneSummaries, (item) => record(item, recapFields))),
  ]);
  const memories = join([
    block('事实记忆', list(memory.facts, (item) => record(item, memoryFields))),
    block('活跃伏笔', list(memory.threads, (item) => record(item, memoryFields))),
    block('POV 已知秘密', list(secrets.povKnown, (item) => record(item, memoryFields))),
    block('POV 未知秘密护栏（不得写成视角人物已知）', list(secrets.povUnawareGuard, (item) => record(item, memoryFields))),
    Array.isArray(secrets.povUnawareGuard) && secrets.povUnawareGuard.length
      ? '当前视角人物尚不知道以下秘密，禁止在心理活动或台词中泄露' : '',
  ]);
  const instructions = join([
    block('当前正文（原文）', fields(context.currentVersion, 'id chapterId sceneId source wordCount changeSummary content')),
    block('局部选区与锚点（原文）', fields(context.selection, 'mode baseVersionId startOffset endOffset beforeContext selectedText afterContext')),
    fields(context, 'userInput userGuidance feedback mode count targetWordCount'),
    block('本次请求', fields(context.request, requestFields)),
    list(context.adjustmentSource, candidate), list(context.selectedDrafts, candidate),
  ]);
  const directory = join(['characterDirectory', 'locationDirectory'].map((key) => {
    const rows = list(context[key], (item) => {
      const row = asRow(item);
      return text(row.id) ? `${text(row.id)} | ${text(row.name)} | ${Array.isArray(row.aliases) ? row.aliases.map(text).filter(Boolean).join('、') : text(row.aliases)}` : '';
    });
    return rows ? `${key === 'characterDirectory' ? '人物' : '地点'}：id | 名称 | 别名\n${rows}` : '';
  }));
  return [
    ['项目基调与执笔规范', join([fields(context.project, projectFields),
      block('题材', list(context.genres, (item) => fields(item, 'name isPrimary'))),
      block('标签', list(context.tags, (item) => fields(item, 'name'))), craft(context.writingCraft)])],
    ['分卷与章纲定位', positioning], ['本场目标与节拍', scenes], ['出场人物、状态与关系', people],
    ['地点与相关世界设定', world], ['紧邻前情与交接', recaps], ['长期记忆与保密护栏', memories],
    ['当前正文与本次指令', instructions], ['可选实体 ID 目录', directory],
  ].filter(([, body]) => body).map(([title, body]) => `【${title}】\n${body}`).join('\n\n');
}

export function formatWritingContextBrief(context: Record<string, unknown>): string { return formatContext(context); }
export function formatPlanningContextBrief(context: Record<string, unknown>): string { return formatContext(context); }
