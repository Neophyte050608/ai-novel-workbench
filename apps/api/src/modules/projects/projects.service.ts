import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { CreateProjectDto } from './dto/create-project.dto';
import { UpdateProjectDto } from './dto/update-project.dto';
import { normalizeNullableJsonFields, validateWrite, writeSchemas } from '../../common/validation/write-input';
import { lockProject } from '../../infrastructure/prisma/row-lock';
import { normalizeWritingCraftConfig, validateWritingCraftConfig } from '@ai-novel/shared-types';

const activeResourceCount = { where: { deletedAt: null } } as const;
const pendingStoryDraftWhere = { deletedAt: null, status: 'pending', targetType: { in: ['story_character', 'story_location', 'story_relationship'] as string[] } } as const;

const projectInclude = {
  genres: { include: { genre: true }, orderBy: { createdAt: 'asc' as const } },
  tags: { include: { tag: true }, orderBy: { createdAt: 'asc' as const } },
  _count: {
    select: {
      chapters: activeResourceCount,
      characters: activeResourceCount,
      worldItems: activeResourceCount,
      generationTasks: true,
      generatedDrafts: { where: pendingStoryDraftWhere },
    },
  },
} as const;

function splitRelations<T extends CreateProjectDto | UpdateProjectDto>(dto: T) {
  const { genreIds, tagIds, primaryGenreId, ...data } = dto;
  return { data, genreIds, tagIds, primaryGenreId };
}

function uniqueIds(ids: string[] | undefined, field: string) {
  if (!ids) {
    return undefined;
  }
  const normalized: string[] = [];
  for (const id of ids) {
    const trimmed = id.trim();
    if (!trimmed) {
      throw new BadRequestException(`${field} cannot contain empty values`);
    }
    normalized.push(trimmed);
  }
  return [...new Set(normalized)];
}

function normalizePrimaryGenreId(value: string | null | undefined): string | undefined {
  if (value === undefined) return undefined;
  if (value === null || !value.trim()) {
    throw new BadRequestException('primaryGenreId cannot be empty');
  }
  return value.trim();
}

@Injectable()
export class ProjectsService {
  private readonly taxonomyCache = new Map<string, { value: Awaited<ReturnType<ProjectsService['getContextTaxonomy']>>; expiresAt: number }>();
  private readonly taxonomyVersion = new Map<string, number>();
  constructor(private readonly prisma: PrismaService) {}

  private invalidateTaxonomyCache(projectId: string) {
    this.taxonomyVersion.set(projectId, (this.taxonomyVersion.get(projectId) ?? 0) + 1);
    this.taxonomyCache.delete(projectId);
  }

  getActiveProject(projectId: string, client: Prisma.TransactionClient = this.prisma) {
    return client.project.findFirst({ where: { id: projectId, deletedAt: null } });
  }

  getActiveProjectForContext(projectId: string, selection: Prisma.Project$generatedDraftsArgs, client: Prisma.TransactionClient = this.prisma) {
    return client.project.findFirst({
      where: { id: projectId, deletedAt: null }, include: { generatedDrafts: selection },
    });
  }

  async getContextTaxonomy(projectId: string): Promise<{ genres: Prisma.ProjectGenreGetPayload<{ include: { genre: true } }>[]; tags: Prisma.ProjectTagGetPayload<{ include: { tag: true } }>[] }> {
    const cached = this.taxonomyCache.get(projectId);
    if (cached && cached.expiresAt > Date.now()) return structuredClone(cached.value);
    const version = this.taxonomyVersion.get(projectId) ?? 0;
    const [genres, tags] = await Promise.all([
      this.prisma.projectGenre.findMany({ where: { projectId }, include: { genre: true }, orderBy: { createdAt: 'asc' } }),
      this.prisma.projectTag.findMany({ where: { projectId }, include: { tag: true }, orderBy: { createdAt: 'asc' } }),
    ]);
    const value = { genres, tags };
    if ((this.taxonomyVersion.get(projectId) ?? 0) === version) {
      for (const [key, entry] of this.taxonomyCache) if (entry.expiresAt <= Date.now()) this.taxonomyCache.delete(key);
      this.taxonomyCache.set(projectId, { value: structuredClone(value), expiresAt: Date.now() + 15_000 });
    }
    return value;
  }

  updateProfile(projectId: string, data: Prisma.ProjectUpdateInput, client: Prisma.TransactionClient) {
    const metadata = this.normalizeWritingCraftMetadata(data.metadata);
    return client.project.update({
      where: { id: projectId, deletedAt: null },
      data: metadata === data.metadata ? data : { ...data, metadata },
    });
  }

  async list() {
    const { generatedDrafts: _generatedDrafts, ...counts } = projectInclude._count.select;
    const projects = await this.prisma.project.findMany({
      where: { deletedAt: null },
      include: { ...projectInclude, _count: { select: counts } },
      orderBy: { updatedAt: 'desc' },
    });
    if (!projects.length) return [];
    const drafts = await this.prisma.generatedDraft.groupBy({
      by: ['projectId'], where: { ...pendingStoryDraftWhere, projectId: { in: projects.map((project) => project.id) } },
      _count: { _all: true },
    });
    const draftCounts = new Map(drafts.map((draft) => [draft.projectId, draft._count._all]));
    return projects.map((project) => ({ ...project, _count: { ...project._count, generatedDrafts: draftCounts.get(project.id) ?? 0 } }));
  }

  async get(id: string, client: Prisma.TransactionClient = this.prisma) {
    const project = await client.project.findFirst({
      where: { id, deletedAt: null },
      include: projectInclude,
    });

    if (!project) {
      throw new NotFoundException(`Project ${id} not found`);
    }

    return project;
  }

  async create(dto: CreateProjectDto, client: Prisma.TransactionClient = this.prisma) {
    this.validateCreate(dto);
    const { data, genreIds, tagIds, primaryGenreId } = splitRelations(dto);
    const normalizedData = this.normalizeProjectData(data);
    const normalizedGenreIds = uniqueIds(genreIds, 'genreIds');
    const normalizedTagIds = uniqueIds(tagIds, 'tagIds');
    const normalizedPrimaryGenreId = normalizePrimaryGenreId(primaryGenreId);
    await this.validateRelations(normalizedGenreIds, normalizedTagIds, normalizedPrimaryGenreId, client);

    return client.project.create({
      data: {
        ...normalizedData,
        title: dto.title.trim(),
        genres: normalizedGenreIds?.length
          ? { create: normalizedGenreIds.map((genreId) => ({ genreId, isPrimary: genreId === normalizedPrimaryGenreId || (!normalizedPrimaryGenreId && genreId === normalizedGenreIds[0]) })) }
          : undefined,
        tags: normalizedTagIds?.length ? { create: normalizedTagIds.map((tagId) => ({ tagId })) } : undefined,
      },
      include: projectInclude,
    });
  }

  async update(id: string, dto: UpdateProjectDto) {
    this.validateUpdate(dto);
    const { data, genreIds, tagIds, primaryGenreId } = splitRelations(dto);
    const normalizedData = this.normalizeProjectData(data);
    const normalizedGenreIds = uniqueIds(genreIds, 'genreIds');
    const normalizedTagIds = uniqueIds(tagIds, 'tagIds');
    const normalizedPrimaryGenreId = normalizePrimaryGenreId(primaryGenreId);

    const project = await this.prisma.$transaction(async (tx) => {
      await lockProject(tx, id, true);
      const existing = await tx.project.findFirst({ where: { id, deletedAt: null }, select: { id: true } });
      if (!existing) {
        throw new NotFoundException(`Project ${id} not found`);
      }

      await this.validateRelations(normalizedGenreIds, normalizedTagIds, normalizedPrimaryGenreId, tx);

      if (normalizedGenreIds) {
        await tx.projectGenre.deleteMany({ where: { projectId: id } });
        if (normalizedGenreIds.length) {
          await tx.projectGenre.createMany({
            data: normalizedGenreIds.map((genreId) => ({ projectId: id, genreId, isPrimary: genreId === normalizedPrimaryGenreId || (!normalizedPrimaryGenreId && genreId === normalizedGenreIds[0]) })),
          });
        }
      }
      if (normalizedTagIds) {
        await tx.projectTag.deleteMany({ where: { projectId: id } });
        if (normalizedTagIds.length) {
          await tx.projectTag.createMany({ data: normalizedTagIds.map((tagId) => ({ projectId: id, tagId })) });
        }
      }
      return tx.project.update({ where: { id }, data: normalizedData, include: projectInclude });
    });
    this.invalidateTaxonomyCache(id);
    return project;
  }

  async remove(id: string) {
    const project = await this.prisma.$transaction(async (tx) => {
      await lockProject(tx, id, true);
      const existing = await tx.project.findFirst({ where: { id, deletedAt: null }, select: { id: true } });
      if (!existing) {
        throw new NotFoundException(`Project ${id} not found`);
      }

      return tx.project.update({
        where: { id },
        data: { deletedAt: new Date() },
        include: projectInclude,
      });
    });
    this.invalidateTaxonomyCache(id);
    return project;
  }

  private validateCreate(dto: CreateProjectDto) {
    validateWrite(dto, writeSchemas.project);
    if (!dto || typeof dto.title !== 'string' || dto.title.trim().length === 0) {
      throw new BadRequestException('title is required');
    }
  }

  private validateUpdate(dto: UpdateProjectDto) {
    validateWrite(dto, writeSchemas.project);
    if (!dto || Object.keys(dto).length === 0) {
      throw new BadRequestException('request body cannot be empty');
    }
    if (dto.title !== undefined && (typeof dto.title !== 'string' || dto.title.trim().length === 0)) {
      throw new BadRequestException('title cannot be empty');
    }
  }

  private normalizeProjectData<T extends Omit<CreateProjectDto | UpdateProjectDto, 'genreIds' | 'tagIds' | 'primaryGenreId'>>(data: T) {
    return normalizeNullableJsonFields({
      ...data,
      ...(Object.hasOwn(data, 'metadata') ? { metadata: this.normalizeWritingCraftMetadata(data.metadata) } : {}),
      title: typeof data.title === 'string' ? data.title.trim() : data.title,
    }, 'project') as Omit<T, 'metadata'> & { metadata?: Prisma.InputJsonValue | typeof Prisma.DbNull };
  }

  private normalizeWritingCraftMetadata<T>(metadata: T): T {
    if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata) || !Object.hasOwn(metadata, 'writingCraft')) {
      return metadata;
    }
    const raw = (metadata as Record<string, unknown>).writingCraft;
    const issues = validateWritingCraftConfig(raw);
    if (issues.length) throw new BadRequestException(issues);
    return { ...metadata, writingCraft: normalizeWritingCraftConfig(raw) };
  }

  private async validateRelations(genreIds?: string[], tagIds?: string[], primaryGenreId?: string, client: Prisma.TransactionClient = this.prisma) {
    if (primaryGenreId && (!genreIds || !genreIds.includes(primaryGenreId))) {
      throw new BadRequestException('primaryGenreId must be included in genreIds');
    }

    if (genreIds?.length) {
      const count = await client.genre.count({ where: { id: { in: genreIds }, isEnabled: true, deletedAt: null } });
      if (count !== genreIds.length) {
        throw new BadRequestException('genreIds contains unknown or disabled genre');
      }
    }

    if (tagIds?.length) {
      const count = await client.tag.count({ where: { id: { in: tagIds }, isEnabled: true, deletedAt: null } });
      if (count !== tagIds.length) {
        throw new BadRequestException('tagIds contains unknown or disabled tag');
      }
    }
  }
}
