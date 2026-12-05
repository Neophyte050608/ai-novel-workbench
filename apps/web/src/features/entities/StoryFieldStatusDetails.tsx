import { storyCharacterFields, storyLocationFields } from '@ai-novel/shared-types';

export function StoryFieldStatusDetails({ value }: { value: unknown }) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const entries = Object.entries(value).filter(([, status]) => status && typeof status === 'object');
  if (!entries.length) return null;
  return <section>
    <h4>待确定与不适用字段</h4>
    <dl>{entries.map(([key, raw]) => {
      const status = raw as { state?: string; reason?: string };
      const field = [...storyCharacterFields, ...storyLocationFields].find((item) => item.key === key);
      return <div key={key}><dt>{field?.label ?? key} · {status.state === 'not_applicable' ? '不适用' : '待确定'}</dt>
        <dd>{status.reason}</dd></div>;
    })}</dl>
  </section>;
}
