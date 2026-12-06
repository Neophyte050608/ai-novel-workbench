import { Button } from '@douyinfe/semi-ui';
import { useState } from 'react';

export type PreparationStageTarget = 'info' | 'locations' | 'rules' | 'factions' | 'relationships' | 'planning' | 'scenes' | 'chapters';
const stages = [
  { id: 'dossier', title: '立意卷宗', detail: '核对故事种子、主题和基调，让后续构思有据可依。', target: 'info', action: '打开小说卷宗' },
  { id: 'world', title: '世界舞台', detail: '构思地点与行动舞台；规则、势力在各自档案中维护。', target: 'locations', action: '打开地点风物' },
  { id: 'cast', title: '群像关系', detail: '先识别故事角色，再建立人物档案，并审阅依赖人物的关系建议。', target: 'relationships', action: '打开关系脉络' },
  { id: 'planning', title: '卷章规划', detail: '将已经采用的卷宗、人物与舞台整理为分卷目标和章节计划。', target: 'planning', action: '打开卷章规划' },
  { id: 'scenes', title: '场景拆解', detail: '在章节执笔中按章纲拆解场景，或到场景工坊检查计划与交接。', target: 'scenes', action: '打开场景工坊' },
  { id: 'writing', title: '章节执笔', detail: '按场景计划起草或润色正文，提炼摘要与交接，逐项决定激活和确认。', target: 'chapters', action: '打开章节执笔' },
] as const;

export function PreparationStageGuide({ kind, disabled, onKindChange, onOpenStage, counts }: {
  kind: 'characters' | 'locations'; disabled: boolean; onKindChange: (kind: 'characters' | 'locations') => void;
  onOpenStage?: (target: PreparationStageTarget) => void;
  counts: { characters: number; locations: number; pending: number };
}) {
  const [selectedStage, setSelectedStage] = useState<string>();
  const current = stages.find(stage => stage.id === (selectedStage ?? (kind === 'characters' ? 'cast' : 'world')))!;
  const [beat, setBeat] = useState(1);
  function locate(value: number, id: string) {
    setBeat(value);
    const host = document.getElementById(id);
    host?.scrollIntoView({ block: 'start', behavior: 'auto' });
    host?.focus({ preventScroll: true });
  }
  return <div className="preparation-stage-guide">
    <nav className="preparation-stage-rail" aria-label="六阶段创作流程">
      {stages.map((stage, index) => <button key={stage.id} type="button" aria-pressed={current.id === stage.id}
        disabled={disabled} onClick={() => setSelectedStage(stage.id)}>
        <span className="preparation-stage-number">{index + 1}</span><strong>{stage.title}</strong>
        <small>{stage.id === 'world' ? `已采用 ${counts.locations} 地` : stage.id === 'cast' ? `已采用 ${counts.characters} 人`
          : stage.id === 'dossier' ? '创作依据' : '进入对应工作台'}</small>
      </button>)}
    </nav>
    <section className="preparation-stage-observation" aria-label="本阶创作指引">
      <div><strong>{current.title} · 书灵案头观察</strong><p>{current.detail}</p></div>
      <div className="preparation-stage-tools">
        {current.id === 'world' && kind !== 'locations' ? <Button disabled={disabled} onClick={() => onKindChange('locations')}>在本页构思地点</Button> : null}
        {current.id === 'cast' && kind !== 'characters' ? <Button disabled={disabled} onClick={() => onKindChange('characters')}>在本页构思人物</Button> : null}
        <Button disabled={!onOpenStage || disabled} onClick={() => onOpenStage?.(current.target)}>{current.action}</Button>
        {current.id === 'world' ? <Button disabled={!onOpenStage || disabled} onClick={() => onOpenStage?.('rules')}>打开世界规则</Button> : null}
        {current.id === 'scenes' ? <Button disabled={!onOpenStage || disabled} onClick={() => onOpenStage?.('chapters')}>去章节执笔拆场景</Button> : null}
      </div>
    </section>
    <nav className="preparation-beat-rail" aria-label="本轮三拍推演">
      {[
        [1, '一 · 递纸笺', '定要求与参考资料', 'preparation-letter'],
        [2, '二 · 定骨架', kind === 'characters' ? '识别角色、核对数量与定位' : '核对地点数量与方向', 'preparation-skeleton'],
        [3, '三 · 灵光落墨', counts.pending ? `${counts.pending} 项待审，采用后写入档案` : '查看生成与审阅结果', 'preparation-review'],
      ].map(([value, title, detail, id]) => <button type="button" key={value} aria-pressed={beat === value}
        onClick={() => locate(Number(value), String(id))}><strong>{title}</strong><small>{detail}</small></button>)}
    </nav>
  </div>;
}
