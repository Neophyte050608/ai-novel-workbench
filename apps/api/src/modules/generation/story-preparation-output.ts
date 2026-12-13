import { BadRequestException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { characterRoleOptions, isCharacterRelationshipType, storyCharacterFields, storyFieldIssues, storyLocationFields, storyEntityKinds, storyEntityRegistry, type StoryEntityKind, type StoryEntitySpec } from '@ai-novel/shared-types';

type RecordValue = Record<string, any>;
type Output = { payload: Prisma.InputJsonObject; textPreview: string; metadata: Prisma.InputJsonObject };

function record(value: unknown): RecordValue {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new BadRequestException('生成项必须是对象');
  return value as RecordValue;
}
function required(value: unknown, label: string): string {
  if (typeof value !== 'string' || !value.trim()) throw new BadRequestException(`${label}字段必须有文字`);
  return value.trim();
}
function identityNames(item: RecordValue): string[] {
  if (!Array.isArray(item.aliases) || item.aliases.some((alias: unknown) => typeof alias !== 'string')) throw new BadRequestException('aliases must be a string array');
  return [...new Set([required(item.name, 'name'), ...item.aliases.map((alias: string) => alias.trim()).filter(Boolean)])];
}
function assertEvidence(rawEvidence: unknown, identities: string[], source: string): string {
  const evidence = required(rawEvidence, '原文证据');
  if (!source.includes(evidence) || !identities.some((name) => name.length > 0 && evidence.includes(name))) throw new BadRequestException('原文证据无法对应来源和姓名');
  return evidence;
}
function sourceText(value: unknown): string {
  if (typeof value === 'string') return value;
  if (!value || typeof value !== 'object') return '';
  return Object.values(value).map(sourceText).join('\n');
}

export function parseStoryPreparationOutput(text: string, context: RecordValue): Output[] {
  let parsed: RecordValue;
  try {
    parsed = record(JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)));
  } catch {
    throw new BadRequestException('LLM output must be valid JSON');
  }
  const request = record(context.request);
  const { mode, kind, count } = request;
  if (storyEntityKinds.includes(kind as StoryEntityKind) && kind !== 'characters' && kind !== 'locations') {
    return parseWorldEntityItems(parsed, context, storyEntityRegistry[kind as StoryEntityKind]);
  }
  const directory = context.existingNames ?? { characters: [], locations: [] };
  const metadata = { mode, schemaVersion: 2, count, instruction: request.instruction ?? '' };
  if (mode === 'cast') {
    if (!Array.isArray(parsed.cast) || !parsed.cast.length) throw new BadRequestException('未识别到故事角色');
    const keys = new Set<string>();
    const names = new Set<string>();
    const source = Object.values(context.project ?? {}).filter((value) => typeof value === 'string').join('\n');
    const cast = parsed.cast.map((value: unknown) => {
      const item = record(value);
      const key = required(item.key, 'key');
      const identities = identityNames(item);
      if (keys.has(key) || identities.some((name) => names.has(name))) throw new BadRequestException('角色身份或 key 重复，请归并别名');
      keys.add(key);
      identities.forEach((name) => names.add(name));
      if (!characterRoleOptions.some((option) => option.value === item.roleType)) throw new BadRequestException('故事定位无效');
      const evidence = assertEvidence(item.evidence, identities, source);
      const existing = (directory.characters ?? []).filter((entity: RecordValue) => [entity.name, ...(entity.aliases ?? [])].some((name: string) => identities.includes(name)));
      if (existing.length > 1) throw new BadRequestException('角色姓名与多个已有档案冲突');
      const pending = (context.pendingCharacters ?? []).find((draft: RecordValue) => [draft.payload.name, ...(draft.payload.aliases ?? [])].some((name: string) => identities.includes(name)));
      return { key, name: identities[0], aliases: identities.slice(1), roleType: item.roleType, evidence,
        ...(existing[0] ? { existingCharacterId: existing[0].id } : {}),
        ...(pending ? { pendingDraftId: pending.id } : {}) };
    });
    const protagonist = context.project?.protagonist;
    if (typeof protagonist === 'string' && protagonist.trim()
      && !cast.some((item: RecordValue) => item.roleType === 'protagonist' && [item.name, ...item.aliases].some((name: string) => protagonist.includes(name)))) {
      throw new BadRequestException('识别结果遗漏卷宗主角，请重新识别');
    }
    return [{ payload: { cast }, textPreview: `故事角色 · ${cast.length} 人`, metadata: { ...metadata, kind: 'cast' } }];
  }

  if (mode === 'classify') {
    const targets = context.relationshipTargets ?? [];
    const items = Array.isArray(parsed.relationships) ? parsed.relationships : [];
    if (items.length !== targets.length) throw new BadRequestException('关系分类未覆盖所选资料');
    const seen = new Set<string>();
    return items.map((value: unknown) => {
      const item = record(value);
      const target = targets.find((entry: RecordValue) => entry.targetId === item.targetId);
      if (!target || seen.has(item.targetId)) throw new BadRequestException('关系分类目标无效或重复');
      seen.add(item.targetId);
      if (!isCharacterRelationshipType(item.relationType)) throw new BadRequestException('关系类型必须使用标准分类');
      const label = required(item.label, '具体关系');
      return {
        payload: { relationType: item.relationType, label, description: target.description ?? null,
          sourceKey: target.sourceId, targetKey: target.endpointTargetId, direction: target.direction },
        textPreview: label,
        metadata: { ...metadata, kind: 'relationships', targetId: item.targetId, baselineUpdatedAt: target.baselineUpdatedAt,
          originalRelationType: target.relationType },
      };
    });
  }

  const fields = kind === 'characters' ? storyCharacterFields : storyLocationFields;
  if (parsed[kind] !== undefined && !Array.isArray(parsed[kind])) throw new BadRequestException('人物或地点结果必须是数组');
  if (parsed.relationships !== undefined && !Array.isArray(parsed.relationships)) throw new BadRequestException('关系结果必须是数组');
  const raw = Array.isArray(parsed[kind]) ? parsed[kind] : [];
  const expected = mode === 'complete' ? context.completionTargets.length : count;
  const relationshipFeedback = mode === 'add' && kind === 'characters' && count === 0
    && context.adjustmentSources?.length > 0;
  if (!raw.length && mode !== 'extract' && !relationshipFeedback) throw new BadRequestException('LLM output did not include any usable story entity');
  if (mode !== 'extract' && raw.length !== expected) throw new BadRequestException(`生成数量须为 ${expected}，实际 ${raw.length}`);
  if (mode === 'extract' && raw.length > 10) throw new BadRequestException('一次最多提取 10 项资料');
  const keys = new Set<string>();
  const identities = new Set<string>();
  const targetsSeen = new Set<string>();
  const outputs: Output[] = raw.map((value: unknown, index: number) => {
    const item = record(value);
    const completionTarget = mode === 'complete' ? context.completionTargets.find((entry: RecordValue) => entry.targetId === item.targetId) : undefined;
    if (mode === 'complete' && (!completionTarget || targetsSeen.has(item.targetId))) throw new BadRequestException('补全目标无效或重复');
    if (completionTarget) targetsSeen.add(item.targetId);
    const allowed = completionTarget ? completionTarget.missingFields : fields.map((field) => field.key);
    const payload = Object.fromEntries(allowed.filter((key: string) => key in item).map((key: string) => [key, item[key]]));
    payload.fieldStatus = item.fieldStatus === undefined ? {} : item.fieldStatus;
    if (!payload.fieldStatus || typeof payload.fieldStatus !== 'object' || Array.isArray(payload.fieldStatus)) throw new BadRequestException('字段状态必须是对象');
    for (const [field, value] of Object.entries(payload)) {
      if (typeof value === 'string') payload[field] = value.trim();
    }
    if (Array.isArray(payload.aliases)) payload.aliases = [...new Set(payload.aliases.map((alias: unknown) => typeof alias === 'string' ? alias.trim() : alias).filter((alias: unknown) => alias !== ''))];
    if (completionTarget) {
      if (item.name !== undefined && item.name !== completionTarget.current.name && !allowed.includes('name')) throw new BadRequestException('补全不能修改已有姓名');
      if (item.key !== undefined && (typeof item.key !== 'string' || !item.key.trim())) throw new BadRequestException('补全临时 key 无效');
      const unexpected = Object.keys(item).filter((key) => ![...allowed, 'targetId', 'fieldStatus', 'key', 'name'].includes(key));
      if (unexpected.length) throw new BadRequestException(`补全不能修改已有字段 ${unexpected.join(', ')}`);
      if (Object.keys(payload.fieldStatus).some((key) => !allowed.includes(key))) throw new BadRequestException('补全待定状态超出范围');
    }
    const issues = storyFieldIssues(payload, completionTarget ? fields.filter((field) => allowed.includes(field.key)) : fields);
    if (issues.length) throw new BadRequestException(issues.join('；'));
    let key: string | undefined;
    let extractEvidence: string | undefined;
    if (!completionTarget) {
      const names = identityNames(payload);
      if (names.some((name) => identities.has(name))) throw new BadRequestException('生成结果存在重名或别名身份冲突');
      names.forEach((name) => identities.add(name));
      const existing = (directory[kind] ?? []).find((entity: RecordValue) => [entity.name, ...(entity.aliases ?? [])].some((name: string) => names.includes(name)));
      if (existing) throw new BadRequestException(`已有资料 ${existing.name}，请使用字段补全`);
      if ((context.pendingEntities ?? []).some((draft: RecordValue) => [draft.payload.name, ...(draft.payload.aliases ?? [])].some((name: string) => names.includes(name)))) {
        throw new BadRequestException('该资料已有待审建议，请审阅原建议');
      }
      if (kind === 'characters') {
        key = typeof item.key === 'string' && item.key.trim() ? item.key.trim() : `c${index + 1}`;
        if (keys.has(key) || (directory.characters ?? []).some((entry: RecordValue) => entry.id === key)) throw new BadRequestException('character keys must be unique and different from existing character IDs');
        keys.add(key);
        payload.key = key;
        if (item.castKey) payload.castKey = item.castKey;
      }
      if (mode === 'extract') extractEvidence = assertEvidence(item.evidence, names, sourceText(context.sourceMaterial.content));
    }
    const feedbackIdentity = (context.identityRequirements ?? []).find((identity: RecordValue) => identity.key === key);
    if (feedbackIdentity) {
      for (const field of ['name', 'aliases', 'roleType', 'castKey']) {
        if (JSON.stringify(payload[field]) !== JSON.stringify(feedbackIdentity[field])) throw new BadRequestException('调整不能改变故事已有角色身份');
      }
    }
    return {
      payload: payload as Prisma.InputJsonObject,
      textPreview: completionTarget ? `${completionTarget.current.name} · 补全` : String(payload.name),
      metadata: { ...metadata, kind, actualCount: raw.length, ...(key ? { key } : {}),
        ...(mode === 'prepare' && item.castKey ? { requiredIdentity: { name: payload.name, aliases: payload.aliases, roleType: payload.roleType, castKey: item.castKey } } : {}),
        ...(feedbackIdentity ? { requiredIdentity: { name: feedbackIdentity.name, aliases: feedbackIdentity.aliases, roleType: feedbackIdentity.roleType, castKey: feedbackIdentity.castKey } } : {}),
        ...(completionTarget ? { targetId: item.targetId, baselineUpdatedAt: completionTarget.baselineUpdatedAt, fieldKeys: allowed } : {}),
        ...(mode === 'extract' ? { evidence: extractEvidence, sourceMaterial: Object.fromEntries(Object.entries(context.sourceMaterial).filter(([key]) => key !== 'content')) as Prisma.InputJsonObject } : {}) },
    };
  });
  if ((context.identityRequirements ?? []).some((identity: RecordValue) => !keys.has(identity.key))) throw new BadRequestException('调整遗漏故事已有角色身份');
  if (mode === 'prepare') {
    for (const member of context.requiredCharacters ?? []) {
      const output = outputs.find((entry) => entry.payload.castKey === member.key);
      if (!output || output.payload.name !== member.name || output.payload.roleType !== member.roleType
        || JSON.stringify(output.payload.aliases) !== JSON.stringify(member.aliases)) throw new BadRequestException(`遗漏或改变故事角色 ${member.name}`);
    }
    if (outputs.filter((entry) => entry.payload.castKey).length !== (context.requiredCharacters ?? []).length) throw new BadRequestException('目录身份引用无效');
  }
  if (kind === 'characters' && mode !== 'complete') {
    const endpoints = new Set([...keys, ...(directory.characters ?? []).map((item: RecordValue) => item.id)]);
    const seen = new Set<string>();
    for (const value of parsed.relationships ?? []) {
      const item = record(value);
      if (!isCharacterRelationshipType(item.relationType)) throw new BadRequestException('关系类型必须使用标准分类');
      if (!endpoints.has(item.sourceKey) || !endpoints.has(item.targetKey) || item.sourceKey === item.targetKey) throw new BadRequestException('关系端点悬空或相同');
      const direction = item.direction ?? 'directed';
      if (!['directed', 'bidirectional'].includes(direction)) throw new BadRequestException('invalid relationship direction');
      const pair = direction === 'bidirectional' ? [item.sourceKey, item.targetKey].sort() : [item.sourceKey, item.targetKey];
      const duplicateKey = JSON.stringify([...pair, item.relationType]);
      if (seen.has(duplicateKey)) throw new BadRequestException('关系重复');
      seen.add(duplicateKey);
      const payload = { sourceKey: item.sourceKey, targetKey: item.targetKey, relationType: item.relationType,
        label: required(item.label, '具体关系'), description: required(item.description, '关系说明'), direction,
        ...(item.importance !== undefined ? { importance: item.importance } : {}) };
      if (item.importance !== undefined && (!Number.isInteger(item.importance) || item.importance < 0 || item.importance > 10)) throw new BadRequestException('importance must be an integer between 0 and 10');
      let relationshipEvidence: string | undefined;
      if (mode === 'extract') {
        relationshipEvidence = required(item.evidence, '关系原文证据');
        const directoryCharacters = directory.characters ?? [];
        const endpointNames = (endpoint: string) => {
          const entity = outputs.find((entry) => entry.payload.key === endpoint)?.payload
            ?? directoryCharacters.find((entry: RecordValue) => entry.id === endpoint);
          return entity ? [entity.name, ...(entity.aliases ?? [])] : [];
        };
        if (!sourceText(context.sourceMaterial.content).includes(relationshipEvidence)
          || ![item.sourceKey, item.targetKey].every((endpoint) => endpointNames(endpoint).some((name: string) => relationshipEvidence!.includes(name)))) {
          throw new BadRequestException('关系原文证据无法对应来源与两端人物');
        }
      }
      outputs.push({ payload, textPreview: payload.label, metadata: { ...metadata, kind: 'relationships',
        ...(mode === 'extract' ? {
          sourceMaterial: Object.fromEntries(Object.entries(context.sourceMaterial).filter(([key]) => key !== 'content')) as Prisma.InputJsonObject,
          evidence: relationshipEvidence,
        } : {}) } });
    }
  }
  if (!outputs.length && mode !== 'extract') throw new BadRequestException('LLM output did not include any usable story entity');
  return outputs;
}

function parseWorldEntityItems(parsed: RecordValue, context: RecordValue, spec: StoryEntitySpec): Output[] {
  const { mode, count } = context.request;
  if (!['add', 'complete', 'extract'].includes(mode)) throw new BadRequestException('invalid story preparation mode');
  const items = parsed[spec.payloadKey];
  if (!Array.isArray(items)) throw new BadRequestException(`${spec.payloadKey} 结果必须是数组`);
  if (Object.keys(parsed).some((key) => key !== spec.payloadKey)) throw new BadRequestException('结果包含其他类别或未知字段');
  const targets = mode === 'complete' ? context.completionTargets : [];
  if (mode === 'complete' && (!Array.isArray(targets) || !targets.length)) throw new BadRequestException('补全目标不可用');
  const expected = mode === 'complete' ? targets.length : count;
  if (mode !== 'extract' && (!Number.isInteger(expected) || expected < 1 || expected > 10 || items.length !== expected)) {
    throw new BadRequestException(`生成数量须为 ${expected}，实际 ${items.length}`);
  }
  if (mode === 'extract' && items.length > 10) throw new BadRequestException('一次最多提取 10 项资料');
  const fields = spec.fields.map((field) => field.key);
  const targetIds = new Set<string>();
  const identities = new Set<string>();
  return items.map((value: unknown) => {
    const item = record(value);
    const target = mode === 'complete' ? targets.find((entry: RecordValue) => entry.targetId === item.targetId) : undefined;
    if (mode === 'complete' && (!target || typeof item.targetId !== 'string' || !item.targetId.trim() || targetIds.has(item.targetId))) {
      throw new BadRequestException('补全目标无效或重复');
    }
    const allowed: string[] = target ? target.missingFields : fields;
    if (target) {
      if (!Array.isArray(allowed) || !allowed.length || new Set(allowed).size !== allowed.length || allowed.some((key) => !fields.includes(key))) {
        throw new BadRequestException('补全字段范围无效');
      }
      if (typeof target.baselineUpdatedAt !== 'string' || !Number.isFinite(Date.parse(target.baselineUpdatedAt))
        || new Date(target.baselineUpdatedAt).toISOString() !== target.baselineUpdatedAt) throw new BadRequestException('补全基线无效');
      targetIds.add(item.targetId);
      if (!allowed.includes(spec.nameField) && item[spec.nameField] !== undefined && item[spec.nameField] !== target.current[spec.nameField]) {
        throw new BadRequestException('补全不能修改已有身份');
      }
    }
    const accepted = [...allowed, 'fieldStatus', ...(target ? ['targetId', spec.nameField] : mode === 'extract' ? ['evidence'] : [])];
    const unexpected = Object.keys(item).filter((key) => !accepted.includes(key));
    if (unexpected.length) throw new BadRequestException(`生成项包含范围之外或未知字段 ${unexpected.join(', ')}`);
    const payload: RecordValue = Object.fromEntries(allowed.filter((key) => Object.prototype.hasOwnProperty.call(item, key)).map((key) => {
      const value = item[key];
      return [key, typeof value === 'string' ? value.trim()
        : spec.fields.find((field) => field.key === key)?.list && Array.isArray(value)
          ? [...new Set(value.map((alias: unknown) => typeof alias === 'string' ? alias.trim() : alias).filter((alias: unknown) => alias !== ''))]
          : value];
    }));
    payload.fieldStatus = item.fieldStatus === undefined ? {} : item.fieldStatus;
    if (!payload.fieldStatus || typeof payload.fieldStatus !== 'object' || Array.isArray(payload.fieldStatus)) throw new BadRequestException('字段状态必须是对象');
    if (Object.keys(payload.fieldStatus).some((key) => !allowed.includes(key) || !Object.prototype.hasOwnProperty.call(payload, key))) {
      throw new BadRequestException('待定状态超出字段范围或缺少对应 null 字段');
    }
    const issues = storyFieldIssues(payload, spec.fields, mode !== 'complete');
    if (issues.length) throw new BadRequestException(issues.join('；'));
    if (target && !allowed.some((key) => Object.prototype.hasOwnProperty.call(payload, key))) throw new BadRequestException('补全必须提供可写字段');
    let evidence: string | undefined;
    if (!target) {
      const names = [required(payload[spec.nameField], spec.nameField), ...(spec.hasAliases ? payload.aliases : [])];
      if (names.some((name) => identities.has(name))) throw new BadRequestException('生成结果存在重名或别名身份冲突');
      names.forEach((name) => identities.add(name));
      const existing = (context.existingNames?.[spec.payloadKey] ?? []).find((entry: RecordValue) =>
        [entry.name, ...(entry.aliases ?? [])].some((name) => typeof name === 'string' && names.includes(name.trim())));
      if (existing) throw new BadRequestException(`已有资料 ${existing.name}，请使用字段补全`);
      if ((context.pendingEntities ?? []).some((draft: RecordValue) => {
        const candidate = draft.payload ?? {};
        return [candidate[spec.nameField], ...(spec.hasAliases ? candidate.aliases ?? [] : [])].some((name) => names.includes(name));
      })) throw new BadRequestException('该资料已有待审建议，请审阅原建议');
      if (mode === 'extract') {
        evidence = required(item.evidence, '原文证据');
        if (!sourceText(context.sourceMaterial?.content).includes(evidence) || !names.some((name) => evidence!.includes(name))) {
          throw new BadRequestException('原文证据无法对应来源和名称');
        }
        payload.evidence = evidence;
      }
    }
    return {
      payload: payload as Prisma.InputJsonObject,
      textPreview: target ? `${target.current[spec.nameField]} · 补全` : payload[spec.nameField],
      metadata: {
        mode, kind: spec.kind, schemaVersion: 2, count, actualCount: items.length, instruction: context.request.instruction ?? '',
        ...(target ? { targetId: item.targetId, baselineUpdatedAt: target.baselineUpdatedAt, fieldKeys: allowed } : {}),
        ...(mode === 'extract' ? { evidence: evidence!,
          sourceMaterial: Object.fromEntries(Object.entries(context.sourceMaterial).filter(([key]) => key !== 'content')) as Prisma.InputJsonObject } : {}),
      },
    };
  });
}
