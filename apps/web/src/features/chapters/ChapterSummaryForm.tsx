import { Form, Typography } from '@douyinfe/semi-ui';
import { useState } from 'react';
import { summaryInitialValues, type EditingSummaryState } from './writingModels';

type FormApi = Parameters<NonNullable<React.ComponentProps<typeof Form>['getFormApi']>>[0];

export function ChapterSummaryForm({ editing, setFormApi, onDirty }: {
  editing: EditingSummaryState; setFormApi: (api: FormApi) => void; onDirty: () => void;
}) {
  const [values] = useState(() => summaryInitialValues(editing, editing.currentVersionId));
  return <Form initValues={values} getFormApi={setFormApi} labelPosition="top" onValueChange={onDirty}>
    <Form.TextArea field="summary" label="章节摘要" rules={[{ required: true, message: '请填写章节摘要' }]} autosize={{ minRows: 5, maxRows: 12 }} />
    <Form.Input field="chapterVersionId" label="关联章节正文版本（可选）" />
    <Form.TextArea field="keyEventsText" label="关键事件（可选）" extraText="可以每行写一条，也可以粘贴 JSON。" autosize={{ minRows: 3, maxRows: 8 }} />
    <Form.TextArea field="characterChangesText" label="人物变化（可选）" extraText="可以每行写一条，也可以粘贴 JSON。" autosize={{ minRows: 3, maxRows: 8 }} />
    <Form.TextArea field="newFactsText" label="新增事实（可选）" extraText="可以每行写一条，也可以粘贴 JSON。" autosize={{ minRows: 3, maxRows: 8 }} />
    <Typography.Text type="tertiary" size="small">保存与 AI 提炼均先落为草稿；确认摘要不会自动写入事实或人物状态。</Typography.Text>
  </Form>;
}
