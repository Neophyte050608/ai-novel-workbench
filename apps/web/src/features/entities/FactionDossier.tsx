import { Button, Typography } from '@douyinfe/semi-ui';
import { ReadingField } from '../../shared/ui/book-spirit';
import { GroupedDetails } from './GroupedFields';
import { FactionFieldEditor } from './FactionFieldEditor';
import { displayFieldValue, type DetailGroup, type EntityRecord } from './model';
import type { useEntityModule } from './useEntityModule';
import { StoryEntityCompletionPanel } from './StoryEntityCompletionPanel';

const fields = [
  ['summary', '简介'], ['description', '详细描述'], ['ideology', '核心理念'],
  ['goal', '当前目标'], ['structure', '组织架构'], ['resources', '掌握资源'],
] as const;
const { Title } = Typography;

export function FactionDossier({ projectId, selected, groups, editor, onEdit, onApplied, completionTrigger, hideDetails = false }: {
  projectId: string; onApplied: () => Promise<void>; completionTrigger?: number; hideDetails?: boolean;
  selected: EntityRecord; groups: DetailGroup[];
  editor?: ReturnType<typeof useEntityModule>['editor']; onEdit: (key: string) => void;
}) {
  const metadata = groups.map(group => ({ ...group, fields: group.fields.filter(field =>
    !fields.some(([key]) => key === field.key) && !['name', 'parentId'].includes(field.key)),
  })).filter(group => group.fields.length);
  const stage = selected.fields.latestState;
  return <div className="spirit-faction-dossier">
    {!hideDetails && <><GroupedDetails groups={metadata} values={selected.fields} />
    <section className="spirit-faction-writing-fields paper-list paper-list--sections" aria-label="势力基础设定">
      {fields.map(([key, label]) => <div key={key} className="spirit-character-inline-field">
        {editor?.fieldKey === key ? <FactionFieldEditor editor={editor} groups={groups} /> : <>
          <Button size="small" theme="borderless" disabled={editor?.saving} aria-label={`修改${label}`} onClick={() => onEdit(key)}>改</Button>
          <ReadingField label={label} value={selected.fields[key] == null ? null : String(selected.fields[key])} />
        </>}
      </div>)}
    </section>
    {stage && typeof stage === 'object' && !Array.isArray(stage) ? <section className="spirit-faction-current-stage paper-card--inset" aria-label="当前势力阶段">
      <Title heading={5}>当前阶段记录</Title>
      <p>阶段状态独立于基础设定，在下方「势力状态」记录中维护。</p>
      <dl className="paper-form-grid paper-list--sections">{Object.entries(stage as Record<string, unknown>).filter(([key, value]) =>
        !['id', 'projectId', 'factionId', 'createdAt', 'updatedAt', 'deletedAt', 'canonStatus', 'orderIndex'].includes(key)
        && value !== undefined && value !== null && value !== '').map(([key, value]) => <div key={key}>
        <dt>{stageLabels[key] ?? key}</dt><dd>{displayFieldValue({ key, label: key }, value)}</dd>
      </div>)}</dl>
    </section> : null}</>}
    <StoryEntityCompletionPanel projectId={projectId} entity={selected} kind="factions" disabled={Boolean(editor?.editing)} onApplied={onApplied} completionTrigger={completionTrigger} />
  </div>;
}
const stageLabels: Record<string, string> = {
  stage: '阶段', status: '状态', goal: '目标', resourceState: '资源状况', powerLevel: '力量水平',
  influenceLevel: '影响力', internalState: '内部状况', publicReputation: '公众评价', conflictSummary: '冲突摘要',
  eventSummary: '事件摘要', stateNote: '状态备注', chapterId: '所属章节',
};
