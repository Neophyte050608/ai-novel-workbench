import { Form, Select } from '@douyinfe/semi-ui';
import '../../shared/ui/workbench/formLayout.css';
import type { SceneField, SelectOption } from './sceneWorkspaceModel';

export function SceneFieldsForm({ fields, requiredFields, jsonFields, lookupOptions = {} }: { fields: SceneField[]; requiredFields: string[]; jsonFields: string[]; lookupOptions?: Record<string, SelectOption[]> }) {
  return <div className="spirit-form-grid">
    {fields.map((field) => {
      const rules = requiredFields.includes(field.key) ? [{ required: true, message: `请填写${field.label}` }] : undefined;
      const long = field.long;
      const helpText = jsonFields.includes(field.key) ? '可填写列表、分点或简短说明；留空会清空该字段。' : undefined;
      const options = field.options ?? lookupOptions[field.key];
      const fullRowStyle: React.CSSProperties = { gridColumn: '1 / -1', width: '100%' };
      if (long) return <Form.TextArea key={field.key} field={field.key} label={field.label} extraText={helpText} autosize={field.key === 'content' ? false : { minRows: 5, maxRows: 12 }} rows={field.key === 'content' ? 24 : undefined} fieldStyle={fullRowStyle} style={{ width: '100%' }} textareaStyle={field.key === 'content' ? writingTextareaStyle : longTextareaStyle} resize="vertical" rules={rules} />;
      if (options) return <Form.Select key={field.key} field={field.key} label={field.label} placeholder={field.placeholder ?? '请选择'} rules={rules} showClear style={{ width: '100%' }}>{options.map((option) => <Select.Option key={option.value} value={option.value}>{option.label}</Select.Option>)}</Form.Select>;
      if (field.key === 'orderIndex' || field.key === 'wordCount') return <Form.InputNumber key={field.key} field={field.key} label={field.label} style={{ width: '100%' }} rules={rules} />;
      return <Form.Input key={field.key} field={field.key} label={field.label} placeholder={field.placeholder} rules={rules} />;
    })}
  </div>;
}

const writingTextareaStyle: React.CSSProperties = {
  minHeight: '52vh',
  lineHeight: 1.8,
  fontSize: 15,
};

const longTextareaStyle: React.CSSProperties = {
  minHeight: 140,
  lineHeight: 1.7,
};
