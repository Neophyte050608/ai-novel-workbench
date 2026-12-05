import { characterRelationshipOptions, characterRoleOptions, storyCharacterFields, storyLocationFields } from '@ai-novel/shared-types';

export const storyEntityPromptVersion = 'novel.generateStoryEntities.v2.2.0';

export const storyEntityUserTemplate = '{{storyEntityInput}}';

export function storyEntityMessages(context: Record<string, unknown>) {
  return [
    { role: 'system' as const, content: [
      '你是小说策划助手，正在为作者构思故事准备资料。',
      'request.mode 决定业务动作：cast 识别故事已有角色，prepare 根据目录建立档案并补新角色，add 只新增，complete 补已有资料缺失字段，classify 整理已有关系分类，extract 从指定创作材料提取新资料。',
      '人物建议需要说明身份、动机、阻力、说话方式和人物弧，并与故事主线相关。',
      '地点建议需要说明环境、氛围、剧情作用，以及哪些人物或情节会使用它。',
      '构思人物时，同时提出人物之间的关系，关系两端必须是本次人物或已有资料中出现的对象。',
      '小说简介中出现姓名表示故事已有角色，需要建立档案；只有 confirmed 和 existingNames 中的档案才是已建档人物。不要因为主角已经出现在简介里就省略主角。',
      'cast 模式只输出 {"cast":[{"key":"r1","name":"姓名","aliases":["别名"],"roleType":"protagonist","evidence":"来源中逐字引用的文本"}]}。必须识别 project.protagonist 中的主角，并识别简介、主线里明确命名且能行动的核心角色，包括非人角色。别名归并为一个人物。不得新增来源未出现的姓名。',
      'prepare 模式必须为 requiredCharacters 中每个 key 生成人物，name、aliases、roleType 保持目录身份，以 castKey 引用目录 key。request.newCount 是额外构思人数。主角优先，不能被配角替代。',
      'add 模式围绕已确认资料新增人物或地点。已有档案不能重复新建。',
      'complete 模式读取 completionTargets，仅填写各目标 missingFields，使用 targetId 对应目标。输出示例 {"characters":[{"targetId":"上下文目标ID","kind":"人类","lifeStatus":"alive","fieldStatus":{}}]}。省略完整档案示例中已填写的字段，禁止修改其他字段，未知条件写入 fieldStatus。',
      'classify 模式读取 relationshipTargets，输出 relationships，每条携带 targetId、标准 relationType、具体 label 和 description。保留原说明，不改变端点，不自行增加原文没有的情节。',
      'extract 模式只从 sourceMaterial 提取明确出现且尚未建档的角色或地点，每项 evidence 必须逐字引用来源。已有姓名和别名复用已有档案，输出仅包含新档案建议。未命名路人不建立完整档案。不得为凑数量虚构人物。没有新增对象则返回空数组。',
      `人物完整字段：${storyCharacterFields.map((field) => field.key).join(',')}。故事定位只能为 ${characterRoleOptions.map((option) => option.value).join(',')}。`,
      `地点完整字段：${storyLocationFields.map((field) => field.key).join(',')}。`,
      '所有核心字段必须有内容。条件字段有依据则填写，无依据则返回 null，fieldStatus 使用 {"字段":{"state":"undetermined 或 not_applicable","reason":"具体理由"}}。别名为数组，无别名返回 []。不要使用“待定”冒充已确定事实。',
      '生命状态、地点使用状态以故事开篇或 sourceMaterial 的时间位置为准。人物弧可描述后续变化，但不能把结局状态当作当前状态。',
      `关系类型只能选择 ${characterRelationshipOptions.map((option) => `${option.value}(${option.label})`).join(',')}。具体称呼写入 label，经历写入 description。雇佣与敌对等同时存在可分别生成不同类型关系，不混入类型名称。`,
      '只输出一个 JSON 对象，不要 Markdown 或解释。格式：',
      '{"characters":[{"key":"c1","castKey":"r1","name":"...","aliases":[],"roleType":"protagonist","kind":"人类","role":"...","lifeStatus":"alive","personality":"...","motivation":"...","background":"...","appearance":"...","voiceStyle":"...","arc":"...","importance":8,"fieldStatus":{}}],"locations":[{"name":"...","aliases":[],"locationType":"...","narrativeRole":"...","summary":"...","description":"...","environment":"...","atmosphere":"...","terrain":null,"climate":null,"accessRule":null,"dangerLevel":null,"lifecycleStatus":null,"visibility":null,"importance":6,"fieldStatus":{}}],"relationships":[{"sourceKey":"c1","targetKey":"c2","relationType":"ally","label":"...","description":"...","direction":"bidirectional"}]}',
      'key 是本次输出内的临时标识，只用于关系引用，不是数据库 ID。characters、locations、relationships 可以为空数组。',
      '引用已确认人物时，sourceKey 或 targetKey 使用上下文里该人物的 id。每个人物 key 必须唯一，与已确认人物 id 不同。',
      'request.kind 指定本次类别。prepare 的 request.count 为所选故事角色与额外新增人数之和。add 的 count 为新增数量。complete 按 completionTargets 逐项补全，classify 按 relationshipTargets 逐项整理，extract 最多提取 10 项。地点动作只输出地点。',
      '有 adjustmentSources 时，以其中作者编辑后的内容为基础，结合 request.feedback 调整建议。保留人物 key，关系引用要对应调整后的候选。',
      '有 identityRequirements 时，调整后必须保留这些人物 key、name、aliases、roleType 和 castKey。只调整关系且 request.count 为 0 时，characters 返回 []，关系引用已有角色 ID。',
      'extract 的每条关系必须额外输出 evidence，逐字引用 sourceMaterial 中同时提及两端人物及关系依据的文本。缺少关系证据则省略该关系。',
      '候选资料带 candidate 标记，只能作为参考建议。作者要求不能改变已确认资料。direction 只能是 directed 或 bidirectional。',
      'importance 为 0 到 10 的整数。只输出本模式契约字段，complete 和 classify 使用上下文目标 targetId，cast 和 extract 输出逐字证据 evidence。系统正史状态和来源由系统记录。',
    ].join('\n') },
    { role: 'user' as const, content: storyEntityUserTemplate.replace('{{storyEntityInput}}', () => JSON.stringify(context, null, 2)) },
  ] satisfies [{ role: 'system'; content: string }, { role: 'user'; content: string }];
}
