import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { CreateProjectDto } from './dto/create-project.dto';
import { UpdateProjectDto } from './dto/update-project.dto';
import { validateWrite, writeSchemas } from '../../common/validation/write-input';
import { lockProject } from '../../infrastructure/prisma/row-lock';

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

function uniqueIds(ids?: string[]) {
  if (!ids) {
    return undefined;
  }
  return [...new Set(ids.map((id) => id.trim()).filter(Boolean))];
}

@Injectable()
export class ProjectsService {
  private readonly taxonomyCache = new Map<string, { value: Awaited<ReturnType<ProjectsService['getContextTaxonomy']>>; expiresAt: number }>();
  constructor(private readonly prisma: PrismaService) {}

  getActiveProject(projectId: string, client: Prisma.TransactionClient = this.prisma) {
    return client.project.findFirst({ where: { id: projectId, deletedAt: null } });
  }

  getActiveProjectForContext(projectId: string, selection: Prisma.Project$generatedDraftsArgs, client: Prisma.TransactionClient = this.prisma) {
    return client.project.findFirst({
      where: { id: projectId, deletedAt: null }, relationLoadStrategy: 'join', include: { generatedDrafts: selection },
    });
  }

  async getContextTaxonomy(projectId: string): Promise<{ genres: Prisma.ProjectGenreGetPayload<{ include: { genre: true } }>[]; tags: Prisma.ProjectTagGetPayload<{ include: { tag: true } }>[] }> {
    const cached = this.taxonomyCache.get(projectId);
    if (cached && cached.expiresAt > Date.now()) return structuredClone(cached.value);
    const [genres, tags] = await Promise.all([
      this.prisma.projectGenre.findMany({ where: { projectId }, include: { genre: true }, orderBy: { createdAt: 'asc' } }),
      this.prisma.projectTag.findMany({ where: { projectId }, include: { tag: true }, orderBy: { createdAt: 'asc' } }),
    ]);
    const value = { genres, tags };
    for (const [key, entry] of this.taxonomyCache) if (entry.expiresAt <= Date.now()) this.taxonomyCache.delete(key);
    this.taxonomyCache.set(projectId, { value: structuredClone(value), expiresAt: Date.now() + 15_000 });
    return value;
  }

  updateProfile(projectId: string, data: Prisma.ProjectUpdateInput, client: Prisma.TransactionClient) {
    return client.project.update({ where: { id: projectId, deletedAt: null }, data });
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
    const normalizedGenreIds = uniqueIds(genreIds);
    const normalizedTagIds = uniqueIds(tagIds);
    await this.validateRelations(normalizedGenreIds, normalizedTagIds, primaryGenreId, client);

    return client.project.create({
      data: {
        ...data,
        title: dto.title.trim(),
        genres: normalizedGenreIds?.length
          ? { create: normalizedGenreIds.map((genreId) => ({ genreId, isPrimary: genreId === primaryGenreId || (!primaryGenreId && genreId === normalizedGenreIds[0]) })) }
          : undefined,
        tags: normalizedTagIds?.length ? { create: normalizedTagIds.map((tagId) => ({ tagId })) } : undefined,
      },
      include: projectInclude,
    });
  }

  async update(id: string, dto: UpdateProjectDto) {
    this.validateUpdate(dto);
    const { data, genreIds, tagIds, primaryGenreId } = splitRelations(dto);
    const normalizedGenreIds = uniqueIds(genreIds);
    const normalizedTagIds = uniqueIds(tagIds);
    await this.validateRelations(normalizedGenreIds, normalizedTagIds, primaryGenreId);

    const project = await this.prisma.$transaction(async (tx) => {
      const existing = await tx.project.findFirst({ where: { id, deletedAt: null }, select: { id: true } });
      if (!existing) {
        throw new NotFoundException(`Project ${id} not found`);
      }

      if (normalizedGenreIds) {
        await tx.projectGenre.deleteMany({ where: { projectId: id } });
        if (normalizedGenreIds.length) {
          await tx.projectGenre.createMany({
            data: normalizedGenreIds.map((genreId) => ({ projectId: id, genreId, isPrimary: genreId === primaryGenreId || (!primaryGenreId && genreId === normalizedGenreIds[0]) })),
          });
        }
      }
      if (normalizedTagIds) {
        await tx.projectTag.deleteMany({ where: { projectId: id } });
        if (normalizedTagIds.length) {
          await tx.projectTag.createMany({ data: normalizedTagIds.map((tagId) => ({ projectId: id, tagId })) });
        }
      }
      return tx.project.update({ where: { id }, data: this.normalizeProjectData(data), include: projectInclude });
    });
    this.taxonomyCache.delete(id);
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
    this.taxonomyCache.delete(id);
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

  private normalizeProjectData(data: Omit<CreateProjectDto | UpdateProjectDto, 'genreIds' | 'tagIds' | 'primaryGenreId'>) {
    return {
      ...data,
      title: typeof data.title === 'string' ? data.title.trim() : data.title,
    };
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
