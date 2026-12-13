import { useEffect, useLayoutEffect, useRef } from 'react';
import { Button, Input, InputNumber, Select, Space, TagInput, TextArea } from '@douyinfe/semi-ui';
import { missingStoryFields, storyEntityRegistry, characterRoleOptions, type StoryEntityKind } from '@ai-novel/shared-types';
import { BookSpiritAvatar } from '../../shared/ui/book-spirit';
import { useStoryEntityCompletion } from './useStoryEntityCompletion';
import { isPersistedEntityId, type EntityRecord } from './model';

export function StoryEntityCompletionPanel({ projectId, entity: character, kind, disabled, onApplied, completionTrigger = 0 }: {
  projectId: string; entity: EntityRecord; kind: StoryEntityKind; disabled: boolean; onApplied: () => Promise<void>; completionTrigger?: number;
}) {
  const spec = storyEntityRegistry[kind];
  const { label } = spec;
  const state = useStoryEntityCompletion({ projectId, entity: character, kind, onApplied, disabled });
  const missing = missingStoryFields(character.fields, spec.fields);
  const lastTrigger = useRef(completionTrigger);
  const blocked = disabled || Boolean(state.busy) || state.syncPending || character.fields.canonStatus === 'archived' || !isPersistedEntityId(character.id);

  useEffect(() => {
    if (completionTrigger <= lastTrigger.current) return;
    lastTrigger.current = completionTrigger;
    if (state.draft && !state.visible) {
      state.open();
      return;
    }
    if (!blocked && missing.length > 0 && !state.visible) {
      void state.generate();
    }
  }, [blocked, completionTrigger, disabled, missing.length, state]);

  if (!missing.length && !state.draft && !state.visible) return null;
  return <section className="spirit-character-completion paper-list paper-list--sections" aria-label={`${label}缺失字段补全`}>
    <header className="paper-toolbar--center paper-meta-row paper-list--sections"><div><strong>书灵 · 补全{label}档案</strong><p>{missing.length ? `尚有 ${missing.length} 项资料待补全` : `当前${label}资料已齐备`}，补全建议只作用于缺失字段。</p></div>
      {!state.visible && (state.draft ? <Button size="small" onClick={state.open}>查看待审补全</Button> : <Button className="spirit-ai-button" size="small" disabled={blocked || !missing.length} onClick={() => void state.generate()}>请书灵补全缺失字段</Button>)}
    </header>
    {state.visible && <div className="spirit-character-completion__review paper-list paper-list--fields paper-list--records" aria-busy={Boolean(state.busy)}>
      <div className="spirit-character-completion__status paper-toolbar--center paper-meta-row paper-list--sections"><BookSpiritAvatar size="sm" mood={state.busy === 'generate' ? 'writing' : state.error ? 'alert' : 'idle'} /><span role="status">{state.syncPending ? '补全已采用，正在同步档案资料' : state.busy === 'generate' ? '正在构思补全建议，原有资料保留' : state.draft ? '补全建议待审阅，采用前可以修改' : '本次补全未完成，可以调整要求后重试'}</span></div>
      {state.fields.map((field) => {
        const value = state.values[field.key];
        const status = (state.values.fieldStatus as Record<string, { reason?: string }> | undefined)?.[field.key];
        return <section key={field.key} className="spirit-character-completion__field paper-list paper-list--fields paper-list--records">
          <label htmlFor={`character-suggestion-${field.key}`}>{field.label}</label>
          <small>原文 · {String(character.fields[field.key] ?? '未落笔')}</small>
          {value === null && status ? <p>待定／不适用 · {status.reason}</p>
            : field.list ? <TagInput aria-label={`${field.label}补全建议`} value={Array.isArray(value) ? value as string[] : []} onChange={(value) => state.edit(field.key, value)} disabled={blocked} />
              : field.numeric ? <InputNumber aria-label={`${field.label}补全建议`} value={Number(value)} min={0} max={10} onChange={(value) => state.edit(field.key, value)} disabled={blocked} />
                : field.key === 'roleType' ? <Select aria-label={`${field.label}补全建议`} value={String(value)} optionList={[...characterRoleOptions]} onChange={(value) => state.edit(field.key, value)} disabled={blocked} />
                  : field.key === spec.nameField ? <Input id={`character-suggestion-${field.key}`} aria-label={`${field.label}补全建议`} value={String(value ?? '')} onChange={(value) => state.edit(field.key, value)} disabled={blocked} />
                    : <CompletionTextArea id={`character-suggestion-${field.key}`} label={`${field.label}补全建议`} value={String(value ?? '')} onChange={(value) => state.edit(field.key, value)} disabled={blocked} />}
        </section>;
      })}
      <CompletionTextArea label={`${label}补全调整要求`} placeholder="调整要求（可选）" value={state.instruction} onChange={state.setInstruction} disabled={blocked} />
      {state.error && <p role="alert">{state.error}</p>}
      {state.issues.length > 0 && <p>{state.issues.join('；')}</p>}
      <Space wrap>
        {state.syncPending ? state.error && <Button size="small" disabled={Boolean(state.busy)} onClick={() => void state.retrySync()}>重试资料同步</Button> : <>
          {state.draft && <><Button theme="solid" size="small" disabled={blocked || Boolean(state.issues.length)} onClick={() => void state.apply()}>落墨采用补全</Button><Button size="small" disabled={blocked} onClick={() => void state.discard()}>光散丢弃</Button></>}
          <Button size="small" disabled={blocked || !missing.length} onClick={() => void state.generate()}>{state.draft ? '按要求调整' : '重试补全'}</Button>
        </>}
        <Button size="small" disabled={Boolean(state.busy) || state.syncPending} onClick={state.close}>收起建议</Button>
      </Space>
    </div>}
  </section>;
}

function CompletionTextArea({ id, label, value, onChange, placeholder, disabled }: {
  id?: string; label: string; value: string; onChange: (value: string) => void; placeholder?: string; disabled: boolean;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return;
    let active = true;
    const measure = () => {
      if (!active || !node.clientWidth) return;
      const style = window.getComputedStyle(node);
      const number = (value: string) => parseFloat(value) || 0;
      const padding = number(style.paddingTop) + number(style.paddingBottom);
      const border = number(style.borderTopWidth) + number(style.borderBottomWidth);
      const rowHeight = number(style.lineHeight) || number(style.fontSize) * 1.5;
      node.style.height = 'auto';
      node.style.height = `${Math.max(node.scrollHeight, rowHeight * 2 + padding) + border}px`;
    };
    measure();
    const frame = typeof window.requestAnimationFrame === 'function' ? window.requestAnimationFrame(measure) : undefined;
    let width = node.clientWidth;
    const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(() => {
      if (width === node.clientWidth) return;
      width = node.clientWidth;
      measure();
    });
    observer?.observe(node);
    void document.fonts?.ready.then(measure);
    return () => { active = false; if (frame !== undefined) window.cancelAnimationFrame(frame); observer?.disconnect(); };
  }, [value]);
  return <TextArea ref={ref} id={id} aria-label={label} value={value} onChange={onChange}
    placeholder={placeholder} disabled={disabled} rows={2} autosize={{ minRows: 2 }} />;
}
