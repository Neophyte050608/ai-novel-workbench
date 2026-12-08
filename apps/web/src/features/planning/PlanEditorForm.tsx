import { Form, Select } from '@douyinfe/semi-ui';
import { useEffect, useRef } from 'react';
import { statusOptions } from '../../shared/i18n/status';
import type { Volume } from './types';

import type { SemiFormApi as FormApi } from '../../shared/ui/forms/formTypes';
type FieldKey = 'goal' | 'outline' | 'pov' | 'constraints';
const statuses = statusOptions(['planned', 'confirmed', 'archived'] as const);

export function PlanEditorForm({ initialValues, field, volumes, setFormApi, onDirty, disabled = false }: {
  initialValues: Record<string, unknown>; field?: FieldKey; volumes: Volume[];
  setFormApi: (api: FormApi) => void; onDirty: () => void; disabled?: boolean;
}) {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => { if (field) host.current?.querySelector<HTMLElement>('textarea,input')?.focus({ preventScroll: true }); }, [field]);
  return <div ref={host}><Form disabled={disabled} initValues={initialValues} getFormApi={setFormApi} labelPosition="top" onValueChange={onDirty}>
    {!field && <div className="spirit-form-grid paper-form-grid">
      <Form.Input field="title" label="计划标题" />
      <Form.Select field="volumeId" label="所属分卷" showClear placeholder="未分卷" style={{ width: '100%' }}>
        {volumes.map((volume) => <Select.Option key={volume.id} value={volume.id}>{volume.title}</Select.Option>)}
        {typeof initialValues.volumeId === 'string' && !volumes.some((volume) => volume.id === initialValues.volumeId)
          && <Select.Option value={initialValues.volumeId}>原分卷已不可用（可清空或重选）</Select.Option>}
      </Form.Select>
    </div>}
    {(!field || field === 'goal') && <Form.TextArea field="goal" label="章节目标" aria-label="章节目标" autosize={{ minRows: 3, maxRows: 6 }} />}
    {(!field || field === 'outline') && <Form.TextArea field="outline" label="章节大纲" aria-label="章节大纲" autosize={{ minRows: 4, maxRows: 10 }} />}
    {!field ? <div className="spirit-form-grid spirit-form-grid--three paper-form-grid">
      <Form.Input field="pov" label="POV / 视角" />
      <Form.InputNumber field="orderIndex" label="排序" min={0} style={{ width: '100%' }} />
      <Form.Select field="status" label="状态" style={{ width: '100%' }}>{statuses.map((option) => <Select.Option key={option.value} value={option.value}>{option.label}</Select.Option>)}</Form.Select>
    </div> : field === 'pov' && <Form.Input field="pov" label="POV / 视角" />}
    {(!field || field === 'constraints') && <Form.TextArea field="constraints" label="约束/备注" aria-label="约束/备注" extraText="可写分点、简短说明或 JSON；留空会清空。" autosize={{ minRows: 3, maxRows: 8 }} />}
  </Form></div>;
}
