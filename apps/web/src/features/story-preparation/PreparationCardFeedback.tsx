import { useState } from 'react';
import { Button } from '@douyinfe/semi-ui';
import { AiInstructionInput } from '../../shared/ui/workbench/AiInstructionInput';

export function PreparationCardFeedback({ title, disabled, onAdjust }: {
  title: string; disabled: boolean; onAdjust: (feedback: string) => Promise<unknown>;
}) {
  const [feedback, setFeedback] = useState('');
  return <details className="preparation-card-feedback">
    <summary>给这张卡片提意见</summary>
    <AiInstructionInput label={`${title}调整意见`} value={feedback} onChange={setFeedback} rows={2} disabled={disabled}
      placeholder="例如，让动机更具体，保留已经确认的姓名与定位。" />
    <p>反馈会重点调整这张卡片，并重新生成本轮待审建议。已采用的档案继续作为参考。</p>
    <Button disabled={disabled || !feedback.trim()} onClick={() => void onAdjust(feedback.trim())}>重点调整并重拟本轮</Button>
  </details>;
}
