import { useEffect, useRef } from 'react';
import { Form } from '@douyinfe/semi-ui';
import { characterRoleOptions } from '@ai-novel/shared-types';
import { moduleConfigs } from './config';
import { GroupedForm } from './GroupedFields';
import type { useEntityModule } from './useEntityModule';

const characterEditableGroups = moduleConfigs.characters.groups.filter((group) => !group.title.includes('关系')).map((group) => ({
  ...group,
  fields: group.fields.filter((field) => field.key !== 'currentState').map((field) => field.key === 'roleType' ? { ...field, options: [...characterRoleOptions] }
    : field.key === 'lifeStatus' ? { ...field, options: [{ value: 'alive', label: '存活' }, { value: 'dead', label: '已故' }, { value: 'missing', label: '失踪' }, { value: 'unknown', label: '未知' }] }
      : field),
}));

export function CharacterFieldEditor({ editor }: { editor: ReturnType<typeof useEntityModule>['editor'] }) {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => { if (editor.fieldKey) host.current?.querySelector<HTMLElement>('textarea,input')?.focus({ preventScroll: true }); }, [editor.fieldKey]);
  const groups = editor.fieldKey ? characterEditableGroups.map((group) => ({ ...group, fields: group.fields.filter((field) => field.key === editor.fieldKey) })).filter((group) => group.fields.length) : characterEditableGroups;
  return <div ref={host}><Form initValues={editor.initialValues} getFormApi={editor.setFormApi} labelPosition="top" onValueChange={editor.markDirty}>
    <GroupedForm groups={groups} nameLabel={moduleConfigs.characters.nameLabel} namePlaceholder={moduleConfigs.characters.namePlaceholder} />
  </Form></div>;
}
