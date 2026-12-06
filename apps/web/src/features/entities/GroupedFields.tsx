import { Form, Select, Space, Tag, Typography } from '@douyinfe/semi-ui';
import '../../shared/ui/workbench/formLayout.css';
import { t } from '../../shared/i18n';
import { statusColor } from '../../shared/ui/statusColor';
import { EmptyFieldsFold, ReadingField } from '../../shared/ui/book-spirit';
import { partitionDetailGroups, displayFieldValue, formValue, isEmptyDisplayValue, isRelationField, isStatusField, relationItems, type DetailField, type DetailGroup } from './model';

const { Title, Text, Paragraph } = Typography;

export function ReadonlyRelationSummary({ groups, values }: { groups: DetailGroup[]; values: Record<string, unknown> }) {
  if (groups.length === 0) return null;
  return <section style={{ width: '100%', padding: 'var(--spirit-space-1) 0 var(--spirit-space-4)', borderBottom: '1px solid var(--semi-color-border)' }}>
    <Title heading={5} style={{ margin: '0 0 var(--spirit-space-3)' }}>关系摘要（只读）</Title>
    <GroupedDetails groups={groups} values={values} />
  </section>;
}

export function GroupedDetails({ groups, values, collapseEmpty = false }: { groups: DetailGroup[]; values: Record<string, unknown>; collapseEmpty?: boolean }) {
  const { populated, missing } = partitionDetailGroups(groups, values);
  const shown = collapseEmpty ? populated : groups;
  return <div className="spirit-grouped-details" style={{ display: 'grid', gap: 'var(--spirit-section-gap)' }}>{shown.map((group) => {
    const shortFields = group.fields.filter((field) => !field.long);
    const longFields = group.fields.filter((field) => field.long);
    return <section key={group.title} style={{ width: '100%', padding: 'var(--spirit-space-1) 0 var(--spirit-space-4)', borderBottom: '1px solid var(--semi-color-border)' }}><Title heading={5} style={{ margin: '0 0 var(--spirit-space-3)' }}>{group.title}</Title>{shortFields.length > 0 ? <div className="spirit-detail-short-fields" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))', columnGap: 'var(--spirit-space-5)', rowGap: 'var(--spirit-space-4)' }}>{shortFields.map((field) => <DetailCard key={field.key} field={field} value={values[field.key]} />)}</div> : null}{longFields.length > 0 ? <div className="spirit-character-reading-fields" style={{ marginTop: shortFields.length > 0 ? 'var(--spirit-space-4)' : undefined }}>{longFields.map((field) => <DetailCard key={field.key} field={field} value={values[field.key]} />)}</div> : null}</section>;
  })}{collapseEmpty ? <EmptyFieldsFold labels={missing.map(field => field.label)}><span>可通过编辑补充。</span></EmptyFieldsFold> : null}</div>;
}

function DetailCard({ field, value }: { field: DetailField; value: unknown }) {
  const empty = isEmptyDisplayValue(value);
  const relation = isRelationField(field.key);
  const items = relationItems(value);
  const text = displayFieldValue(field, value);
  const shouldSpan = relation ? items.length > 2 : Boolean(field.long && !empty && text.length > 48);
  const statusLike = isStatusField(field.key) && !empty;

  if (field.long) return <ReadingField label={field.label} value={empty ? null : text} />;

  return <div style={{ gridColumn: shouldSpan ? '1 / -1' : undefined, minWidth: 0, padding: 'var(--spirit-space-1) 0 var(--spirit-space-2)' }}><Text type="tertiary" size="small" style={{ display: 'block', marginBottom: 'var(--spirit-space-1)', lineHeight: 1.35 }}>{field.label}</Text>{relation && items.length > 0 ? <Space wrap style={{ gap: 'var(--spirit-space-2)', rowGap: 'var(--spirit-space-2)' }}>{items.map((item) => <Tag key={item} size="small">{item}</Tag>)}</Space> : statusLike ? <Tag size="small" color={statusColor(String(value))}>{text}</Tag> : <Paragraph type={empty ? 'tertiary' : undefined} ellipsis={!shouldSpan ? { rows: 2, showTooltip: true } : undefined} style={{ whiteSpace: shouldSpan ? 'pre-wrap' : undefined, margin: '0', lineHeight: 1.55 }}>{text}</Paragraph>}</div>;
}

export function GroupedForm({ groups, nameLabel, namePlaceholder, longFields }: { groups: DetailGroup[]; nameLabel?: string; namePlaceholder?: string; longFields?: Set<string> }) {
  return <div className="spirit-form-groups" style={{ width: '100%' }}>{groups.map((group) => <section key={group.title} className="spirit-form-group" style={{ width: '100%' }}><Title heading={5}>{group.title}</Title><div className="spirit-form-grid">{group.fields.map((field) => {
    const isLong = field.long || longFields?.has(field.key);
    const label = field.key === 'name' && nameLabel ? nameLabel : field.label;
    const placeholder = field.key === 'name' ? namePlaceholder : undefined;
    const rules = field.key === 'name' ? [{ required: true, message: t('modules.formNameRequired') }] : field.key === 'title' ? [{ required: true, message: t('modules.formTitleRequired') }] : undefined;
    if (isLong) return <Form.TextArea key={field.key} field={field.key} label={label} aria-label={label} placeholder={placeholder} autosize={{ minRows: 3, maxRows: 8 }} fieldStyle={{ gridColumn: '1 / -1', minWidth: 0 }} style={{ width: '100%' }} initValue={formValue(undefined)} rules={rules} />;
    if (field.tagInput) return <Form.TagInput key={field.key} field={field.key} label={label} aria-label={label} placeholder="输入后按回车添加" addOnBlur showClear style={{ width: '100%' }} />;
    if (field.options) return <Form.Select key={field.key} field={field.key} label={label} placeholder={placeholder} rules={rules} style={{ width: '100%' }}>{field.options.map((option) => <Select.Option key={option.value} value={option.value}>{option.label}</Select.Option>)}</Form.Select>;
    if (field.key === 'importance' || field.key === 'estimatedChapters' || field.key === 'wordsPerChapter') return <Form.InputNumber key={field.key} field={field.key} label={label} style={{ width: '100%' }} />;
    return <Form.Input key={field.key} field={field.key} label={label} placeholder={placeholder} rules={rules} />;
  })}</div></section>)}</div>;
}
