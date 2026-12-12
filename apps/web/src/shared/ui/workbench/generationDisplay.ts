export type GenerationDisplayPhase = 'preparing' | 'writing' | 'saving' | 'review';

/** Flow positions, rather than a history of steps observed by the browser. */
export function generationDisplay(status: string, hasText: boolean, connecting = false) {
  const terminal = ['succeeded', 'failed', 'canceled'].includes(status);
  const phase: GenerationDisplayPhase = status === 'pending' ? 'preparing'
    : status === 'saving' ? 'saving' : status === 'succeeded' ? 'review' : 'writing';
  const label = status === 'succeeded' ? '生成完成 · 待审阅'
    : status === 'failed' ? '生成失败'
      : status === 'canceled' ? '已停止生成'
        : connecting ? '正在恢复进度连接'
          : status === 'pending' ? '正在准备资料'
            : status === 'saving' ? '正在校验并保存'
              : hasText ? '正在构思与落笔' : '正在等待模型返回';
  const description = status === 'succeeded' ? '建议已保存，审阅后再采用。'
    : status === 'failed' ? (hasText ? '已收到的文字保留在下方，尚不能采用。' : '本次没有生成可采用的建议。')
      : status === 'canceled' ? (hasText ? '已收到的文字保留为未完成预览。' : '本次生成已停止。')
        : connecting ? '返回后继续查看同一次生成，已收到的文字会保留。'
          : status === 'saving' ? '正在检查完整内容，保存后即可审阅。'
            : hasText ? '文字随生成逐步展开，完成后可编辑与采用。'
              : '模型返回内容后，会在下方逐步展开。';
  return { phase, label, description, terminal, active: !terminal, failed: status === 'failed' };
}

export function elapsedGenerationSeconds(startedAt: string | undefined, now: number) {
  const start = startedAt ? Date.parse(startedAt) : NaN;
  return Number.isFinite(start) ? Math.max(0, Math.floor((now - start) / 1000)) : undefined;
}

export function formatGenerationElapsed(seconds: number) {
  return seconds < 60 ? `${seconds} 秒` : `${Math.floor(seconds / 60)} 分 ${seconds % 60} 秒`;
}

export type GenerationSource = { id: string; name: string; kind: string; note?: string; stale?: boolean };
