import { useEffect, useRef } from 'react';
import { Form } from '@douyinfe/semi-ui';
import { GroupedForm } from './GroupedFields';
import { moduleConfigs } from './config';
import type { DetailGroup } from './model';
import type { useEntityModule } from './useEntityModule';

export function FactionFieldEditor({ editor, groups }: {
  editor: ReturnType<typeof useEntityModule>['editor']; groups: DetailGroup[];
}) {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (editor.fieldKey) host.current?.querySelector<HTMLElement>('textarea,input')?.focus({ preventScroll: true });
  }, [editor.fieldKey]);
  const visible = editor.fieldKey ? groups.map(group => ({
    ...group, fields: group.fields.filter(field => field.key === editor.fieldKey),
  })).filter(group => group.fields.length) : groups;
  return <div ref={host}><Form initValues={editor.initialValues} getFormApi={editor.setFormApi}
    labelPosition="top" onValueChange={editor.markDirty} disabled={editor.creating && editor.saving}>
    <GroupedForm groups={visible} nameLabel={moduleConfigs.factions.nameLabel} namePlaceholder={moduleConfigs.factions.namePlaceholder} />
  </Form></div>;
}
