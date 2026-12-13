import { useState } from 'react';
import { Button, Checkbox, Input, Popconfirm, Select, Typography } from '@douyinfe/semi-ui';
import { characterRoleOptions, characterRelationshipOptions, storyEntitySpecByTargetType } from '@ai-novel/shared-types';
import { PreparationCardFeedback } from './PreparationCardFeedback';
import { asRecord, canResolveRelationship, draftFields, draftName, draftGlyph, draftQualityIssues, endpointName, fieldText } from './storyPreparationModel';
import type { GeneratedDraft } from '../ai-drafts/types';
import type { Character, Location } from '../entities/types';
import type { useStoryPreparation } from './useStoryPreparation';

const { Text } = Typography;
export function PreparationDraftCard({ draft, state, confirmedCharacters, confirmedLocations, label, disabled }: {
  draft: GeneratedDraft; state: ReturnType<typeof useStoryPreparation>; confirmedCharacters: Character[];
  confirmedLocations: Location[]; label: string; disabled: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [exitRequested, setExitRequested] = useState(false);
  const review = state.reviews[draft.id];
  const payload = review?.payload ?? asRecord(draft.payload);
  const relationship = draft.targetType === 'story_relationship';
  const metadata = asRecord(draft.generationMetadata);
  const fields = draftFields(draft.targetType).filter(field => !draft.targetId
    || (metadata.mode === 'classify' ? ['relationType', 'label'].includes(field.key)
      : Array.isArray(metadata.fieldKeys) && metadata.fieldKeys.includes(field.key)));
  const qualityIssues = draftQualityIssues(draft, payload);
  const selectedIdentity = Boolean(metadata.requiredIdentity);
  const pending = draft.status === 'pending';
  const mappings = { ...state.endpointMap, ...review?.endpointMap };
  const resolvable = !relationship || Boolean(draft.targetId) || canResolveRelationship(payload, mappings, state.selectedKeys);
  const singleResolvable = !relationship || Boolean(draft.targetId) || canResolveRelationship(payload, mappings, new Set());
  const title = draft.targetId ? draft.textPreview || '资料修订' : relationship
    ? `${endpointName(fieldText(payload.sourceKey), state.activeRound, confirmedCharacters, mappings)} → ${endpointName(fieldText(payload.targetKey), state.activeRound, confirmedCharacters, mappings)}`
    : draftName(draft, payload);
  const spec = storyEntitySpecByTargetType(draft.targetType);
  const similar = !relationship && (draft.targetType === 'story_character' ? confirmedCharacters : draft.targetType === 'story_location' ? confirmedLocations : [])
    .find(item => item.name.trim() === fieldText(payload.name).trim());
  function closeEdit() {
    if (state.isDraftDirty(draft.id)) setExitRequested(true);
    else setEditing(false);
  }
  return <article className={`story-preparation-card preparation-paper-${relationship ? 'relationship' : draft.targetType === 'story_character' ? 'character' : 'location'}`} aria-label={`${title}建议卡`}>
    <header>
      <span className="preparation-card-glyph" aria-hidden="true">{draftGlyph(draft.targetType)}</span>
      {pending ? <Checkbox aria-label={`采用${title}`} checked={Boolean(review?.selected) && resolvable} disabled={disabled || !resolvable}
        onChange={event => state.selectDraft(draft.id, Boolean(event.target.checked))}>{title}</Checkbox> : <strong>{title}</strong>}
      {pending ? <Button size="small" disabled={disabled} onClick={() => editing ? closeEdit() : setEditing(true)}>{editing ? '退出编辑' : '原地微调'}</Button>
        : <Text type="tertiary" size="small">{draft.status === 'applied' ? '已采用' : draft.status === 'superseded' ? '已替代' : '已丢弃'}</Text>}
    </header>
    {pending && similar && <p className="story-preparation-note">与已有{label}“{similar.name}”同名，可选择采用方式或先编辑姓名。</p>}
    {draft.targetId && <p>已有资料修订 · {draft.textPreview}</p>}
    {qualityIssues.length > 0 && <ul className="story-preparation-note">{qualityIssues.map(issue => <li key={issue}>{issue}</li>)}</ul>}
    {Boolean(metadata.evidence) && <p>原文证据 · {String(metadata.evidence)}</p>}
    <div className="story-preparation-card-body">
      <p>{relationship ? characterRelationshipOptions.find(option => option.value === payload.relationType)?.label ?? fieldText(payload.relationType)
        : fieldText(payload.role ?? payload.narrativeRole)}</p>
      <p>{fieldText(payload.motivation ?? payload.summary ?? payload.description)}</p>
      {draft.targetType === 'story_character' && !draft.targetId && pending && confirmedCharacters.length > 0 && <label className="story-preparation-existing">
        <span>采用方式</span>
        <Select aria-label={`${title}采用方式`} value={review?.endpointMap[fieldText(payload.key)] || 'new'} disabled={disabled}
          onChange={value => state.mapEndpoint(draft.id, fieldText(payload.key), value === 'new' ? '' : String(value))}>
          <Select.Option value="new">作为新人物</Select.Option>
          {[...confirmedCharacters].sort((a, b) => Number(b.name === title) - Number(a.name === title)).map(character =>
            <Select.Option key={character.id} value={character.id}>对应已有角色 · {character.name}</Select.Option>)}
        </Select>
        {review?.endpointMap[fieldText(payload.key)] && <Text type="tertiary" size="small">关系将指向所选人物，候选内容供本轮参考。</Text>}
      </label>}
      {relationship && pending && !draft.targetId && <div className="story-preparation-endpoints">
        {!resolvable && <p>关系暂缓，可同时勾选关联人物，或对应到已采用人物。</p>}
        {(['sourceKey', 'targetKey'] as const).map(key => {
          const endpoint = fieldText(payload[key]);
          const candidate = state.activeRound?.drafts.find(item => item.targetType === 'story_character' && asRecord(item.payload).key === endpoint && item.status === 'pending');
          return <div key={key}>
            <Text size="small">{endpointName(endpoint, state.activeRound, confirmedCharacters, mappings)}</Text>
            <Select aria-label={`${key === 'sourceKey' ? '关系起点' : '关系终点'}对应已有角色`} placeholder="对应到已采用人物" showClear disabled={disabled}
              value={review?.endpointMap[endpoint]} onChange={value => state.mapEndpoint(draft.id, endpoint, value ? String(value) : '')}>
              {confirmedCharacters.map(character => <Select.Option key={character.id} value={character.id}>{character.name}</Select.Option>)}
            </Select>
            {candidate && <Button size="small" disabled={disabled} onClick={() => {
              state.selectDraft(candidate.id, true); state.selectDraft(draft.id, true);
            }}>同时采用该人物</Button>}
          </div>;
        })}
      </div>}
      {exitRequested && editing && pending ? <div role="alert" className="preparation-card-exit">
        <p>这张卡片有未保存修改。</p>
        <Button disabled={disabled} onClick={() => setExitRequested(false)}>继续编辑</Button>
        <Button disabled={disabled} type="danger" onClick={() => {
          state.resetDraft(draft.id); setEditing(false); setExitRequested(false);
        }}>放弃这张修改</Button>
      </div> : null}
      {editing && pending ? <div className="story-preparation-fields">{fields.map(field =>
        field.key === 'roleType' || field.key === 'relationType' ? <label key={field.key}>{field.label}<Select
          aria-label={`${title}${field.label}`} value={payload[field.key] as string} disabled={disabled || (selectedIdentity && field.key === 'roleType')}
          optionList={field.key === 'roleType' ? [...characterRoleOptions] : [...characterRelationshipOptions]}
          onChange={value => state.changeField(draft.id, field, String(value))} /></label> :
        <label key={field.key} className="profile-ai-input"><span>{field.label}</span>
          {field.numeric || field.key === spec?.nameField ? <Input aria-label={field.label}
            value={fieldText(payload[field.key])} disabled={disabled || (selectedIdentity && field.key === 'name')}
            onChange={value => state.changeField(draft.id, field, value)} />
            : <textarea aria-label={field.label} rows={3} value={fieldText(payload[field.key])}
              ref={element => { if (element?.scrollHeight) { element.style.height = 'auto'; element.style.height = `${element.scrollHeight + element.offsetHeight - element.clientHeight}px`; } }}
              disabled={disabled || (selectedIdentity && field.key === 'aliases')} onChange={event => state.changeField(draft.id, field, event.currentTarget.value)} />}
        </label>
      )}</div> : <details open><summary>完整建议</summary><dl className="preparation-card-field-grid">
        {fields.filter(field => fieldText(payload[field.key])).map(field =>
          <div key={field.key}><dt>{field.label}</dt><dd>{fieldText(payload[field.key])}</dd></div>)}
      </dl></details>}
      {Object.entries(asRecord(payload.fieldStatus)).map(([key, status]) => <p key={key}>
        {draftFields(draft.targetType).find(field => field.key === key)?.label ?? key} · {asRecord(status).state === 'not_applicable' ? '不适用' : '待确定'} · {String(asRecord(status).reason ?? '')}
      </p>)}
      {pending ? <>
        <div className="preparation-card-actions">
          {editing ? <Button size="small" disabled={disabled} onClick={async () => {
            if (await state.saveDraft(draft.id)) { setEditing(false); setExitRequested(false); }
          }}>保存这张修改</Button> : null}
          <Button size="small" disabled={disabled || !singleResolvable} onClick={() => void state.applyDraft(draft.id)}>采用这张</Button>
          <Popconfirm title="丢弃这张建议？" disabled={disabled} onConfirm={() => void state.discardDraft(draft.id)}>
            <Button size="small" disabled={disabled}>丢弃这张</Button>
          </Popconfirm>
          {!singleResolvable ? <Text size="small" type="tertiary">先采用关联人物，或在下方批量按依赖采用。</Text> : null}
        </div>
        <PreparationCardFeedback title={title} disabled={disabled} onAdjust={feedback => state.generate(feedback, draft.id)} />
      </> : null}
    </div>
  </article>;
}
