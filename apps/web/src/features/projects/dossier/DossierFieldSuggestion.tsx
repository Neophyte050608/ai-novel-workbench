import { Button, TextArea } from '@douyinfe/semi-ui';
import { BookSpiritAvatar } from '../../../shared/ui/book-spirit';
import type { useDossierFieldSuggestion } from './useDossierFieldSuggestion';

export function DossierFieldSuggestion({ label, state }: { label: string; state: ReturnType<typeof useDossierFieldSuggestion> }) {
  return <section className="spirit-dossier-suggestion paper-list paper-list--sections" aria-label={`${label}书灵建议`} aria-busy={Boolean(state.busy)}>
    <header><BookSpiritAvatar size="sm" mood={state.busy === 'generate' ? 'writing' : state.error ? 'alert' : 'idle'} />
      <div><strong>书灵 · {label}</strong><p role="status">{state.busy === 'generate' ? '正在构思建议，原文保留在上方' : '先审阅灵稿，再落墨采用'}</p></div>
      <Button theme="borderless" size="small" disabled={Boolean(state.busy)} onClick={state.close} aria-label={`收起${label}建议`}>收起</Button>
    </header>
    {state.question && <p role="status">书灵需要补充信息 · {state.question}</p>}
    {state.note && <p>{state.note}</p>}
    {state.draft && !state.question && <TextArea aria-label={`${label}建议内容`} value={state.text} onChange={state.edit} disabled={Boolean(state.busy)} autosize={{ minRows: 3, maxRows: 12 }} />}
    <TextArea aria-label={`${label}补写或润色要求`} placeholder="补写或润色要求（可选）" value={state.instruction} onChange={state.updateInstruction} disabled={Boolean(state.busy)} rows={2} />
    {state.error && <p role="alert" className="spirit-dossier-error">{state.error}</p>}
    <footer>
      <Button className="spirit-ai-button" size="small" disabled={Boolean(state.busy)} loading={state.busy === 'generate'} onClick={() => state.key && void state.generate(state.key)}>{state.question ? '补充后生成' : state.draft ? '按要求重新生成' : '重试生成'}</Button>
      {state.draft && !state.question && <Button theme="solid" size="small" disabled={Boolean(state.busy) || !state.canApply} loading={state.busy === 'apply'} onClick={() => void state.apply()}>落墨采用</Button>}
      {state.draft && <Button size="small" disabled={Boolean(state.busy)} onClick={() => void state.discard()}>光散丢弃</Button>}
    </footer>
  </section>;
}
