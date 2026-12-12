import { useEffect, useLayoutEffect, useRef } from 'react';
import { Button, Input, InputNumber, Select, TextArea } from '@douyinfe/semi-ui';
import type { DossierItem } from './projectDossierModel';
import { projectInfoGroups } from './projectDossierModel';

export function DossierFieldEditor({ fieldKey, value, saving, error, onChange, onSave, onCancel }: {
  fieldKey: DossierItem['key']; value: unknown; saving: boolean; error?: string;
  onChange: (value: unknown) => void; onSave: () => void; onCancel: () => void;
}) {
  const field = projectInfoGroups.flatMap((group) => group.fields).find((item) => item.key === fieldKey)!;
  const host = useRef<HTMLDivElement>(null);
  const inputId = `dossier-edit-${fieldKey}`;
  const errorId = `${inputId}-error`;
  useLayoutEffect(() => {
    // Semi's throttled initial resize is cancelled by StrictMode's mount replay.
    // Grow only overflowing initial prose; later edits keep Semi's autosize.
    const textarea = host.current?.querySelector('textarea');
    if (!textarea || textarea.scrollHeight <= textarea.clientHeight) return;
    const style = window.getComputedStyle(textarea);
    const pixels = (value: string) => Number.parseFloat(value) || 0;
    const adjustment = style.boxSizing === 'border-box'
      ? pixels(style.borderTopWidth) + pixels(style.borderBottomWidth)
      : -pixels(style.paddingTop) - pixels(style.paddingBottom);
    textarea.style.height = `${textarea.scrollHeight + adjustment}px`;
  }, []);
  useEffect(() => { host.current?.querySelector<HTMLElement>('textarea, input, [role="combobox"]')?.focus({ preventScroll: true }); }, []);
  const accessibility = { id: inputId, 'aria-label': field.label, 'aria-invalid': Boolean(error), 'aria-describedby': error ? errorId : undefined };
  return <section id={`dossier-field-${fieldKey}`} className="spirit-dossier-field-editor paper-list" aria-label={`编辑${field.label}`} ref={host}>
    <div className="spirit-reading__label"><label htmlFor={inputId}>{field.label}</label><span className="spirit-reading__count">{Array.from(String(value ?? '')).length} 字</span></div>
    <div className="spirit-dossier-field-editor__body">
      {field.options ? <Select {...accessibility} value={String(value ?? '')} optionList={field.options} onChange={onChange} style={{ width: '100%' }} />
        : fieldKey === 'estimatedChapters' || fieldKey === 'wordsPerChapter' ? <InputNumber {...accessibility} value={value == null || value === '' ? undefined : Number(value)} min={0} onChange={onChange} style={{ width: '100%' }} />
          : field.long ? <TextArea {...accessibility} value={String(value ?? '')} onChange={onChange} autosize={{ minRows: 3 }} />
            : <Input {...accessibility} value={String(value ?? '')} onChange={onChange} />}
      {error && <p id={errorId} role="alert" className="spirit-dossier-error">{error}</p>}
      <div className="spirit-dossier-field-editor__actions paper-toolbar--center paper-meta-row">
        <Button theme="solid" size="small" loading={saving} disabled={saving} onClick={onSave}>保存此项</Button>
        <Button size="small" disabled={saving} onClick={onCancel}>取消</Button>
        <span>只保存这一项，其他卷宗内容保持原样</span>
      </div>
    </div>
  </section>;
}
