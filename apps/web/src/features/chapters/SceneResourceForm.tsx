import { Form, Select, Typography } from '@douyinfe/semi-ui';
import { resourceInitialValues, type EditingSceneResourceState } from './writingModels';
import type { SelectOption } from './ChapterWorkspaceParts';
import { longTextareaStyle, writingTextareaStyle } from './chapterDisplay';
import { useState } from 'react';

const { Text } = Typography;
import type { SemiFormApi as FormApi } from '../../shared/ui/forms/formTypes';

const sceneSourceOptions = [
  { label: '手动记录', value: 'user' },
  { label: '导入内容', value: 'imported' },
  { label: '智能辅助', value: 'ai' },
];

export function SceneResourceForm({ editing, formApiSetter, currentVersionId, sceneVersionOptions, sceneOptions, onDirty }: { editing: EditingSceneResourceState; formApiSetter: (api: FormApi) => void; currentVersionId?: string | null; sceneVersionOptions: SelectOption[]; sceneOptions: SelectOption[]; onDirty: () => void }) {
  const [values] = useState(() => resourceInitialValues(editing, currentVersionId));
  return <Form key={editing.formKey ?? `${editing.kind}:${editing.mode}:${editing.mode === 'edit' ? editing.item.id : 'new'}`} initValues={values} getFormApi={formApiSetter} labelPosition="top" onValueChange={onDirty}>
    {editing.kind === 'plan' ? <>
      <Form.Input field="title" label="标题" />
      <Form.TextArea field="goal" label="目标" autosize={{ minRows: 4, maxRows: 10 }} textareaStyle={longTextareaStyle} />
      <Form.TextArea field="outline" label="梗概" autosize={{ minRows: 5, maxRows: 12 }} textareaStyle={longTextareaStyle} />
      <Form.TextArea field="conflict" label="冲突" autosize={{ minRows: 5, maxRows: 12 }} textareaStyle={longTextareaStyle} />
      <Form.TextArea field="choice" label="选择" autosize={{ minRows: 5, maxRows: 12 }} textareaStyle={longTextareaStyle} />
      <Form.TextArea field="consequence" label="后果" autosize={{ minRows: 5, maxRows: 12 }} textareaStyle={longTextareaStyle} />
      <Form.TextArea field="readerPromise" label="读者期待" autosize={{ minRows: 3, maxRows: 8 }} textareaStyle={longTextareaStyle} />
      <Form.TextArea field="readerPayoff" label="读者回报" autosize={{ minRows: 3, maxRows: 8 }} textareaStyle={longTextareaStyle} />
      <Form.TextArea field="nextHook" label="下一场钩子" autosize={{ minRows: 3, maxRows: 8 }} textareaStyle={longTextareaStyle} />
    </> : null}
    {editing.kind === 'version' ? <>
      <div className="spirit-form-grid spirit-form-grid--three paper-form-grid">
        <Form.Select field="source" label="来源" style={{ width: '100%' }}>{sceneSourceOptions.map((option) => <Select.Option key={option.value} value={option.value}>{option.label}</Select.Option>)}</Form.Select>
        <Form.InputNumber field="wordCount" label="字数" style={{ width: '100%' }} />
        <Form.Select field="basedOnVersionId" label="基于正文版本" showClear style={{ width: '100%' }}>{sceneVersionOptions.map((option) => <Select.Option key={option.value} value={option.value}>{option.label}</Select.Option>)}</Form.Select>
      </div>
      <Form.TextArea field="changeSummary" label="变更说明" autosize={{ minRows: 3, maxRows: 8 }} textareaStyle={longTextareaStyle} />
      <Form.Checkbox field="setCurrent" label="正文激活" initValue={true}>保存后设为当前场景正文</Form.Checkbox>
      <Form.TextArea field="content" label="正文" extraText="每次保存为新的场景正文版本；正文激活与正史确认独立。" rules={[{ required: true, message: '请填写正文' }]} autosize={false} rows={24} style={{ width: '100%' }} textareaStyle={writingTextareaStyle} resize="vertical" />
    </> : null}
    {editing.kind === 'summary' ? <>
      <Form.Select field="sceneVersionId" label="关联正文版本" showClear style={{ width: '100%' }}>{sceneVersionOptions.map((option) => <Select.Option key={option.value} value={option.value}>{option.label}</Select.Option>)}</Form.Select>
      <Form.TextArea field="summary" label="摘要" rules={[{ required: true, message: '请填写摘要' }]} autosize={{ minRows: 6, maxRows: 14 }} textareaStyle={longTextareaStyle} />
      <Form.TextArea field="keyEventsText" label="关键事件" extraText="可以每行写一条，也可以粘贴 JSON。" autosize={{ minRows: 4, maxRows: 10 }} textareaStyle={longTextareaStyle} />
      <Form.TextArea field="characterChangesText" label="人物变化" extraText="可以每行写一条，也可以粘贴 JSON。" autosize={{ minRows: 4, maxRows: 10 }} textareaStyle={longTextareaStyle} />
      <Form.TextArea field="newFactsText" label="新增事实" extraText="可以每行写一条，也可以粘贴 JSON。" autosize={{ minRows: 4, maxRows: 10 }} textareaStyle={longTextareaStyle} />
      <Text type="tertiary" size="small">这条摘要确认前，不会作为可靠上下文使用。</Text>
    </> : null}
    {editing.kind === 'handoff' ? <>
      <Form.Select field="sceneVersionId" label="关联正文版本" showClear style={{ width: '100%' }}>{sceneVersionOptions.map((option) => <Select.Option key={option.value} value={option.value}>{option.label}</Select.Option>)}</Form.Select>
      <Form.Select field="nextSceneId" label="指向下一场" showClear style={{ width: '100%' }}>{sceneOptions.map((option) => <Select.Option key={option.value} value={option.value}>{option.label}</Select.Option>)}</Form.Select>
      <Form.TextArea field="readerKnowsText" label="读者已知信息" extraText="可以每行写一条，也可以粘贴 JSON。" autosize={{ minRows: 4, maxRows: 10 }} textareaStyle={longTextareaStyle} />
      <Form.TextArea field="actualChangesText" label="实际变化" extraText="可以每行写一条，也可以粘贴 JSON。" autosize={{ minRows: 4, maxRows: 10 }} textareaStyle={longTextareaStyle} />
      <Form.TextArea field="openQuestionsText" label="未解问题" extraText="可以每行写一条，也可以粘贴 JSON。" autosize={{ minRows: 4, maxRows: 10 }} textareaStyle={longTextareaStyle} />
      <Form.TextArea field="promisesOpenedText" label="开启的伏笔" extraText="可以每行写一条，也可以粘贴 JSON。" autosize={{ minRows: 3, maxRows: 8 }} textareaStyle={longTextareaStyle} />
      <Form.TextArea field="promisesClosedText" label="收束的伏笔" extraText="可以每行写一条，也可以粘贴 JSON。" autosize={{ minRows: 3, maxRows: 8 }} textareaStyle={longTextareaStyle} />
      <Form.TextArea field="nextSceneMustText" label="下一场必须处理" extraText="可以每行写一条，也可以粘贴 JSON。" autosize={{ minRows: 4, maxRows: 10 }} textareaStyle={longTextareaStyle} />
      <Form.TextArea field="riskNotesText" label="风险备注" extraText="可以每行写一条，也可以粘贴 JSON。" autosize={{ minRows: 4, maxRows: 10 }} textareaStyle={longTextareaStyle} />
      <Text type="tertiary" size="small">这条交接确认前，不会作为可靠上下文使用。</Text>
    </> : null}
  </Form>;
}
