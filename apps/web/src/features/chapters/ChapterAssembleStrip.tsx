import { Button, Checkbox, Space, Typography } from '@douyinfe/semi-ui';

export function ChapterAssembleStrip({ includeSceneTitles, setIncludeSceneTitles, assembleActivate,
  setAssembleActivate, assembling, onAssemble, hardBlockerCount }: {
  includeSceneTitles: boolean; setIncludeSceneTitles: (value: boolean) => void;
  assembleActivate: boolean; setAssembleActivate: (value: boolean) => void;
  assembling: boolean; onAssemble: () => void; hardBlockerCount: number;
}) {
  return <section className="spirit-assemble-strip">
    <div className="spirit-assemble-strip__head paper-header paper-meta-row paper-list--sections">
      <div><Typography.Text strong>从场景装配章节正文</Typography.Text>
        <Typography.Text type="tertiary" size="small" style={{ display: 'block', marginTop: 4 }}>
          按场景顺序读取每个场景的当前正文，拼接为新的章节正文版本。软提醒不阻止装配，硬阻塞会禁用装配。
        </Typography.Text></div>
      <Button theme="solid" type="primary" loading={assembling} disabled={hardBlockerCount > 0}
        aria-describedby={hardBlockerCount > 0 ? 'chapter-assemble-disabled-reason' : undefined}
        onClick={onAssemble}>装配章节正文</Button>
    </div>
    <Space wrap spacing={16} style={{ marginTop: 10 }}>
      <Checkbox checked={includeSceneTitles} onChange={event => setIncludeSceneTitles(Boolean(event.target.checked))}>包含场景标题</Checkbox>
      <Checkbox checked={assembleActivate} onChange={event => setAssembleActivate(Boolean(event.target.checked))}>装配后设为当前章节正文</Checkbox>
      {hardBlockerCount > 0 ? <Typography.Text id="chapter-assemble-disabled-reason" type="warning">
        还有 {hardBlockerCount} 个硬阻塞未处理，处理后才能装配。
      </Typography.Text> : null}
    </Space>
  </section>;
}
