import type { WorkspaceSection } from '../../../shared/navigation/workspaceLocation';
import type { WorkbenchNavGroup } from '../../../shared/ui/workbench';
import type { Project } from '../types';

const workspaceNavGroups: WorkbenchNavGroup<WorkspaceSection>[] = [
  {
    title: '执笔创作',
    items: [
      { key: 'info', label: '小说卷宗', hint: '作品档案与草案', glyph: '卷' },
      { key: 'preparation', label: '书灵推演台', hint: '人物 / 舞台 / 创作流程', glyph: '备' },
      { key: 'planning', label: '卷章规划', hint: '分卷 / 章节计划', glyph: '纲' },
      { key: 'chapters', label: '章节执笔', hint: '正文与装配', glyph: '章' },
      { key: 'scenes', label: '场景工坊', hint: '跨章节场景', glyph: '场' },
    ],
  },
  {
    title: '世界脉络',
    items: [
      { key: 'characters', label: '人物档案', hint: '身份 / 阶段状态', glyph: '人' },
      { key: 'relationships', label: '关系脉络', hint: '全书人物与连线', glyph: '络' },
      { key: 'factions', label: '势力关系', hint: '组织与冲突', glyph: '势' },
      { key: 'locations', label: '地点风物', hint: '地点与氛围', glyph: '地' },
      { key: 'species', label: '物种谱系', hint: '族群与生态', glyph: '物' },
    ],
  },
  {
    title: '法度器物',
    items: [
      { key: 'rules', label: '世界规则', hint: '硬规则与代价', glyph: '界' },
      { key: 'worldItems', label: '通用设定', hint: '世界素材', glyph: '设' },
      { key: 'assets', label: '能力与道具', hint: '能力 / 道具', glyph: '器' },
    ],
  },
];

export function getWorkspaceNavGroups(project: Project): WorkbenchNavGroup<WorkspaceSection>[] {
  return workspaceNavGroups.map((group) => ({
    ...group,
    items: group.items.map((item) => ({
      ...item,
      count: item.key === 'chapters' ? project._count?.chapters : item.key === 'characters' ? project._count?.characters : item.key === 'worldItems' ? project._count?.worldItems : item.key === 'preparation' ? project._count?.generatedDrafts || undefined : undefined,
    })),
  }));
}
