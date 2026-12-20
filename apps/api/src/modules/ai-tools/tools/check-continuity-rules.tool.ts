import { Injectable } from '@nestjs/common';
import { normalizeWritingCraftConfig, type AiToolSourceRef } from '@ai-novel/shared-types';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service';
import { ManuscriptService } from '../../manuscript/manuscript.service';
import { ANTI_AI_CLICHE_PHRASES } from '../../prompts/writing-craft.rules';
import {
  ASSET_TYPE_LABELS,
  compactInline,
  formatBulletSection,
  formatEntityAnchor,
  joinBriefSections,
} from '../tool-brief-formatter';
import type { AiToolDefinition, AiToolResult, ToolExecutionContext } from '../tool.types';
import { AssetQueryHelper, normalizeMatchToken } from './asset-query.helper';

const CHECK_TYPES = Object.freeze(['name_conflicts', 'cliches', 'readiness'] as const);
export type ContinuityCheckType = (typeof CHECK_TYPES)[number];

export interface CheckContinuityRulesInput {
  checks: ContinuityCheckType[];
  candidateNames?: string[];
  text?: string;
}

function countOccurrences(text: string, phrase: string): number {
  if (!phrase) return 0;
  let count = 0;
  let cursor = 0;
  while (cursor <= text.length - phrase.length) {
    const idx = text.indexOf(phrase, cursor);
    if (idx === -1) break;
    count += 1;
    cursor = idx + phrase.length;
  }
  return count;
}

@Injectable()
export class CheckContinuityRulesTool {
  constructor(
    private readonly prisma: PrismaService,
    private readonly manuscriptService: ManuscriptService,
    private readonly assetQuery: AssetQueryHelper,
  ) {}

  toDefinition(): AiToolDefinition<CheckContinuityRulesInput> {
    return {
      name: 'check_continuity_rules',
      kind: 'verify',
      description:
        '纯确定性一致性规则检查（零大模型成本）：支持 candidateNames 全书 8 类资产重名/近名冲突检查(name_conflicts)、文本反 AI 套话与项目禁用语扫描(cliches)、以及全书完稿就绪度诊断(readiness)。新建实体前或成稿核查时使用。',
      inputSchema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          checks: {
            type: 'array',
            minItems: 1,
            maxItems: 3,
            items: { type: 'string', enum: CHECK_TYPES },
            description: '要执行的检查项列表：name_conflicts / cliches / readiness。',
          },
          candidateNames: {
            type: 'array',
            minItems: 1,
            maxItems: 30,
            items: { type: 'string', minLength: 1, maxLength: 60 },
            description: '当 checks 包含 name_conflicts 时传入待核查的候选名称列表。',
          },
          text: {
            type: 'string',
            minLength: 1,
            maxLength: 25000,
            description: '当 checks 包含 cliches 时传入待扫描文本片段。',
          },
        },
        required: ['checks'],
      },
      budget: {
        defaultMaxChars: 1600,
        hardMaxChars: 2000,
        maxCallsPerRun: 3,
      },
      guardrails: {},
      describeCall: (input) => `执行确定性规则校验（${input.checks.join('、')}）`,
      execute: (ctx, input) => this.execute(ctx, input),
    };
  }

  private async execute(ctx: ToolExecutionContext, input: CheckContinuityRulesInput): Promise<AiToolResult> {
    const checks = [...new Set(input.checks)];
    const sections: string[] = [];
    const sourceRefs: AiToolSourceRef[] = [];

    if (checks.includes('name_conflicts')) {
      const candidates = (input.candidateNames ?? []).map((n) => n.trim()).filter(Boolean);
      if (candidates.length === 0) {
        sections.push(formatBulletSection('重名冲突检查', ['未提供 candidateNames，已跳过重名比对。']));
      } else {
        const existing = await this.assetQuery.listAllAssetNames(ctx.projectId);
        const conflictLines: string[] = [];

        for (const candidate of candidates) {
          const norm = normalizeMatchToken(candidate);
          if (!norm) continue;
          const exactHits: string[] = [];
          const similarHits: string[] = [];

          for (const item of existing) {
            const allTokens = [item.name, ...item.aliases];
            const isExact = allTokens.some((token) => normalizeMatchToken(token) === norm);
            if (isExact) {
              exactHits.push(formatEntityAnchor(item.assetType, item.name, item.id));
              sourceRefs.push({ type: item.assetType, id: item.id, label: item.name });
              continue;
            }
            const isSimilar = norm.length >= 2 && allTokens.some((token) => {
              const tNorm = normalizeMatchToken(token);
              return tNorm.length >= 2 && (tNorm.includes(norm) || norm.includes(tNorm));
            });
            if (isSimilar && similarHits.length < 3) {
              similarHits.push(`${ASSET_TYPE_LABELS[item.assetType]}:${item.name}#${item.id}`);
            }
          }

          if (exactHits.length > 0) {
            conflictLines.push(`[重名冲突] 「${candidate}」与已有资产完全重名：${exactHits.join('、')}（建议复用现有实体或更换命名）。`);
          } else if (similarHits.length > 0) {
            conflictLines.push(`[近名提示] 「${candidate}」与已有资产名称相近：${similarHits.join('、')}（请确认是否为同一实体）。`);
          }
        }

        if (conflictLines.length === 0) {
          conflictLines.push(`已校验 ${candidates.length} 个候选名称，与全书 8 类资产无重名或近名冲突。`);
        }
        sections.push(formatBulletSection('重名冲突检查', conflictLines));
      }
    }

    if (checks.includes('cliches')) {
      const text = input.text?.trim() ?? '';
      if (!text) {
        sections.push(formatBulletSection('套话与禁词扫描', ['未提供 text 文本，已跳过扫描。']));
      } else {
        const project = await this.prisma.project.findFirst({
          where: { id: ctx.projectId, deletedAt: null },
          select: { id: true, metadata: true },
        });
        const metadata = project?.metadata && typeof project.metadata === 'object' && !Array.isArray(project.metadata)
          ? (project.metadata as Record<string, unknown>)
          : {};
        const craft = metadata.writingCraft ? normalizeWritingCraftConfig(metadata.writingCraft) : null;
        const customForbidden = craft?.forbiddenPhrases ?? [];

        const hitLines: string[] = [];
        for (const phrase of ANTI_AI_CLICHE_PHRASES) {
          const count = countOccurrences(text, phrase);
          if (count > 0) {
            hitLines.push(`[AI套话] 命中“${phrase}” ${count} 次，建议改用具体动作、声响或可观察细节。`);
          }
        }
        for (const phrase of customForbidden) {
          const trimmed = phrase.trim();
          if (!trimmed) continue;
          const count = countOccurrences(text, trimmed);
          if (count > 0) {
            hitLines.push(`[项目禁词] 命中项目禁用语“${trimmed}” ${count} 次，请替换。`);
          }
        }

        if (hitLines.length === 0) {
          hitLines.push(`已扫描 ${text.length} 字文本，未命中通用 AI 套话或项目禁用语。`);
        }
        sections.push(formatBulletSection('套话与禁词扫描', hitLines));
      }
    }

    if (checks.includes('readiness')) {
      const readiness = await this.manuscriptService.getReadiness(ctx.projectId, { includeArchived: false });
      const lines = [
        `全书就绪概览：${readiness.summary.writtenChapters}/${readiness.summary.totalChapters} 章已写（${readiness.summary.totalWordCount} 字），阻断 ${readiness.summary.blockerCount} 项，警告 ${readiness.summary.warningCount} 项，提示 ${readiness.summary.infoCount} 项。`,
      ];
      for (const issue of readiness.issues.slice(0, 10)) {
        const chapterInfo = issue.chapterOrderIndex !== null ? `第${issue.chapterOrderIndex + 1}章 ` : '';
        lines.push(`[${issue.severity}/${issue.type}] ${chapterInfo}${compactInline(issue.title, 40)}：${compactInline(issue.message, 80)}`);
      }
      if (readiness.issues.length > 10) {
        lines.push(`另有 ${readiness.issues.length - 10} 项就绪度提示未展开。`);
      }
      sourceRefs.push({ type: 'project', id: ctx.projectId, label: readiness.projectTitle });
      sections.push(formatBulletSection('全书完稿就绪度诊断', lines));
    }

    return {
      ok: true,
      content: joinBriefSections(sections),
      sourceRefs,
    };
  }
}
