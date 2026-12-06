import { Form } from '@douyinfe/semi-ui';
import { useState } from 'react';
import { SceneFieldsForm } from './SceneFieldsForm';
import { sceneFields, type SelectOption } from './sceneWorkspaceModel';
import type { Scene } from './types';

type FormApi = Parameters<NonNullable<React.ComponentProps<typeof Form>['getFormApi']>>[0];
export function SceneBaseForm({ scene, orderIndex, lookupOptions, setFormApi, onDirty, disabled = false }: {
  scene?: Scene; orderIndex: number; lookupOptions: Record<string, SelectOption[]>;
  setFormApi: (api: FormApi) => void; onDirty: () => void; disabled?: boolean;
}) {
  const [initialValues] = useState(() => scene ?? { status: 'planned', orderIndex });
  const options = { ...lookupOptions };
  for (const key of ['povCharacterId', 'primaryLocationId'] as const) {
    const id = scene?.[key];
    if (id && !options[key]?.some(option => option.value === id)) {
      options[key] = [...(options[key] ?? []), { value: id, label: '原关联已不可用（可清空或重选）' }];
    }
  }
  return <Form disabled={disabled} initValues={initialValues} getFormApi={setFormApi} labelPosition="top" onValueChange={onDirty}>
    <SceneFieldsForm fields={sceneFields} requiredFields={[]} jsonFields={[]} lookupOptions={options} />
  </Form>;
}
