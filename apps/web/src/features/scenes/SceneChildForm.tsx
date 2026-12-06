import { Form } from '@douyinfe/semi-ui';
import { useState } from 'react';
import { SceneFieldsForm } from './SceneFieldsForm';
import { formValues, isDraft, type EditingChildState, type SceneChildConfig, type SelectOption } from './sceneWorkspaceModel';

type FormApi = Parameters<NonNullable<React.ComponentProps<typeof Form>['getFormApi']>>[0];

export function SceneChildForm({ editing, config, lookupOptions, setFormApi, onDirty }: {
  editing: EditingChildState; config: SceneChildConfig; lookupOptions: Record<string, SelectOption[]>;
  setFormApi: (api: FormApi) => void; onDirty: (changes: Record<string, unknown>) => void;
}) {
  const [initialValues] = useState<Record<string, unknown>>(() => ({
    ...formValues(isDraft(editing.item) ? editing.item.fields : editing.item, config), setCurrent: false,
  }));
  const options = { ...lookupOptions };
  for (const key of ['sceneVersionId', 'basedOnVersionId', 'nextSceneId']) {
    const id = initialValues[key];
    if (typeof id === 'string' && !options[key]?.some(option => option.value === id)) {
      options[key] = [...(options[key] ?? []), { value: id, label: '原关联已不可用（可清空或重选）' }];
    }
  }
  return <Form initValues={initialValues} getFormApi={setFormApi} labelPosition="top"
    onValueChange={(_, changed) => onDirty(changed)}>
    <SceneFieldsForm fields={config.fields} requiredFields={config.requiredFields ?? []}
      jsonFields={config.jsonFields ?? []} lookupOptions={options} />
    {config.kind === 'versions' ? <Form.Checkbox field="setCurrent" label="正文激活">保存后设为当前正文</Form.Checkbox> : null}
  </Form>;
}
