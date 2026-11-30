const statusLabels: Record<string, string> = {
  planning: '筹备中',
  active: '进行中',
  paused: '已暂停',
  completed: '已完成',
  draft: '草稿',
  planned: '计划中',
  generating: '生成中',
  writing: '撰写中',
  reviewing: '审阅中',
  done: '已完成',
  confirmed: '已确认',
  ready: '就绪',
  warning: '需注意',
  'not ready': '未就绪',
  error: '错误',
  risk: '风险',
  failed: '失败',
  archived: '已归档',
  disabled: '已禁用',
  public: '公开',
  private: '私密',
  hidden: '隐藏',
  canonical: '正典',
  candidate: '候选',
  deprecated: '弃用',
  user: '手动记录',
  imported: '导入内容',
  ai: '智能辅助',
  current: '当前有效',
  inactive: '未启用',
  unknown: '未知',
  alive: '存活',
  dead: '死亡',
  missing: '失踪',
  common: '常见',
  rare: '稀有',
  unique: '唯一',
};

export function statusLabel(status?: string | null, fallback = '未填写') {
  if (!status) return fallback;
  const normalized = String(status).trim().toLowerCase();
  return statusLabels[normalized] ?? String(status);
}

export function statusOptions<T extends string>(values: readonly T[]) {
  return values.map((value) => ({ value, label: statusLabel(value, value) }));
}
