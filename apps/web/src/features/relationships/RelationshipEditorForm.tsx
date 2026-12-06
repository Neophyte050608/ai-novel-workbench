import { Form, Select } from '@douyinfe/semi-ui';
import { characterRelationshipOptions } from '@ai-novel/shared-types';
import type { Character } from '../entities/types';

type FormApi = Parameters<NonNullable<React.ComponentProps<typeof Form>['getFormApi']>>[0];
export function RelationshipEditorForm({ initial, create, characters, disabled = false, setFormApi, onDirty }: {
  initial: Record<string, unknown>; create: boolean; characters: Character[]; disabled?: boolean;
  setFormApi: (api: FormApi) => void; onDirty: () => void;
}) {
  return <Form initValues={initial} getFormApi={setFormApi} labelPosition="top" disabled={disabled} onValueChange={onDirty}>
    {create ? <div className="spirit-form-grid">
      {(['sourceId', 'targetId'] as const).map((key, index) => <Form.Select key={key} field={key} label={index ? '关系终点' : '关系起点'}
        rules={[{ required: true, message: '请选择人物' }]} style={{ width: '100%' }} filter>
        {characters.map(character => <Select.Option key={character.id} value={character.id}>{character.name}</Select.Option>)}
      </Form.Select>)}
    </div> : null}
    <div className="spirit-form-grid">
      <Form.Select field="relationType" label="标准关系类型" style={{ width: '100%' }}>
        {characterRelationshipOptions.map(option => <Select.Option key={option.value} value={option.value}>{option.label}</Select.Option>)}
        {typeof initial.relationType === 'string' && !characterRelationshipOptions.some(option => option.value === initial.relationType)
          ? <Select.Option value={initial.relationType}>原类型需重选 · {initial.relationType}</Select.Option> : null}
      </Form.Select>
      <Form.Select field="direction" label="方向" style={{ width: '100%' }}>
        <Select.Option value="directed">单向 · 起点 → 终点</Select.Option><Select.Option value="bidirectional">双向 · ↔</Select.Option>
      </Form.Select>
    </div>
    <Form.Input field="label" label="具体称谓 / 标签" />
    <div className="spirit-form-grid">
      <Form.InputNumber field="strength" label="关系强度" min={0} style={{ width: '100%' }} />
      <Form.InputNumber field="importance" label="重要度" min={0} style={{ width: '100%' }} />
      <Form.Input field="startsAt" label="起始章节 / 时间" />
      <Form.Input field="endsAt" label="结束章节 / 时间" />
    </div>
    <Form.Checkbox field="isCurrent" label="有效状态">当前有效</Form.Checkbox>
    <Form.TextArea field="description" label="关系说明" autosize={{ minRows: 4, maxRows: 12 }} />
  </Form>;
}
