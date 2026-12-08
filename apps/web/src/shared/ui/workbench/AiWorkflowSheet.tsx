import type { ReactNode } from 'react';
import { Button, Popconfirm, Space, Typography } from '@douyinfe/semi-ui';
import { BookSpiritAvatar } from '../book-spirit';
import { StreamingPreview } from './StreamingPreview';
import { SpiritTracingSheet, type SpiritTracingSheetProps } from './SpiritTracingSheet';

export interface AiWorkflowSheetProps extends Omit<SpiritTracingSheetProps, 'children'> {
  subtitle?: string;
  modeSwitcher?: ReactNode;
  contextSection?: ReactNode;
  paramsSection?: ReactNode;
  streamingSection?: ReactNode;
  draftSection?: ReactNode;
  footerActions?: SpiritTracingSheetProps['footer'];
  previewLoading?: boolean;
  previewError?: string;
  onRetryPreview?: () => void;
  banner?: { mood: 'writing' | 'draft' | 'idle'; badges: ReactNode; description: ReactNode; action?: ReactNode };
  bannerClassName?: string;
  streamPreview?: Parameters<typeof StreamingPreview>[0];
  contentClassName?: string;
  reviewActions?: {
    className: string;
    discardTitle: string;
    discardContent: string;
    onDiscard: () => Promise<void>;
    onSave: () => Promise<void>;
    busyAction?: string;
    dirty: boolean;
    apply: ReactNode;
  };
  children?: ReactNode;
}

/** Paper geometry and slots only. Domain forms, requests and review decisions belong to features. */
export function AiWorkflowSheet({
  subtitle, modeSwitcher, contextSection, paramsSection, streamingSection, draftSection,
  footerActions, previewLoading, previewError, onRetryPreview, banner, bannerClassName, streamPreview,
  contentClassName, reviewActions, children, ...sheet
}: AiWorkflowSheetProps) {
  const footer = reviewActions ? (requestClose: () => void) => <div className={reviewActions.className}>
    <Popconfirm title={reviewActions.discardTitle} content={reviewActions.discardContent} onConfirm={reviewActions.onDiscard}>
      <Button type="danger" theme="borderless" loading={reviewActions.busyAction === 'discard'}
        disabled={Boolean(reviewActions.busyAction)}>丢弃草案</Button>
    </Popconfirm>
    <Space wrap>
      <Button onClick={requestClose} disabled={Boolean(reviewActions.busyAction)}>稍后处理</Button>
      <Button onClick={reviewActions.onSave} loading={reviewActions.busyAction === 'save'}
        disabled={Boolean(reviewActions.busyAction) || !reviewActions.dirty}>保存草案修改</Button>
      {reviewActions.apply}
    </Space>
  </div> : footerActions ?? sheet.footer;
  return <SpiritTracingSheet {...sheet} footer={footer}>
    {subtitle ? <p>{subtitle}</p> : null}
    {modeSwitcher}
    {contextSection}
    {previewLoading ? <span role="status">正在读取金线参考…</span> : null}
    {previewError ? <div role="alert">
      <span>金线参考读取失败：{previewError}</span>
      <Button size="small" onClick={onRetryPreview}>重试</Button>
    </div> : null}
    <fieldset disabled={sheet.closeDisabled} style={{ border: 0, margin: 0, padding: 0, minWidth: 0 }}>
      <div className={contentClassName}>
      {banner && <div className={bannerClassName}>
        <BookSpiritAvatar size="sm" mood={banner.mood} />
        <div style={{ minWidth: 0, flex: 1 }}>
          <Space wrap spacing={6}>{banner.badges}</Space>
          <Typography.Text type="tertiary" size="small" style={{ display: 'block', marginTop: 4 }}>{banner.description}</Typography.Text>
        </div>
        {banner.action}
      </div>}
      {paramsSection}
      {streamingSection}
      {draftSection}
      {streamPreview ? <StreamingPreview {...streamPreview} /> : null}
      {children}
      </div>
    </fieldset>
  </SpiritTracingSheet>;
}
