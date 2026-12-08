import { BadRequestException, NotFoundException } from '@nestjs/common';
import { validateWrite, writeSchemas } from '../validation/write-input';

/** Services supply the exact model fields and the project or parent check. */
export async function getActive<Where, Row>(
  delegate: { findFirst(args: { where: Where }): PromiseLike<Row | null> },
  where: Where,
  message: string,
  check?: () => Promise<unknown>,
): Promise<Row> {
  await check?.();
  const row = await delegate.findFirst({ where });
  if (!row) throw new NotFoundException(message);
  return row;
}

export async function listScoped<Args, Rows>(
  delegate: { findMany(args: Args): PromiseLike<Rows> },
  args: Args,
  check?: () => Promise<unknown>,
): Promise<Rows> {
  await check?.();
  return delegate.findMany(args);
}

/** Keep domain validation and relation checks in their original order. */
export async function writeScoped<Row>(
  check: () => Promise<unknown>,
  write: () => PromiseLike<Row>,
): Promise<Row> {
  await check();
  return write();
}

export class EntityRuleLinkDto {
  worldRuleId!: string;
  relationType?: string;
  isPrimary?: boolean;
  enforcementLevel?: string;
  notes?: string;
  orderIndex?: number;
}

export class UpdateEntityRuleLinkDto implements Partial<EntityRuleLinkDto> {
  worldRuleId?: string;
  relationType?: string;
  isPrimary?: boolean;
  enforcementLevel?: string;
  notes?: string;
  orderIndex?: number;
}

export function normalizeStrings<T extends Record<string, unknown>>(data: T, fields: string[]) {
  const normalized = { ...data };
  for (const field of fields) {
    const value = normalized[field];
    if (typeof value === 'string') Object.assign(normalized, { [field]: value.trim() });
  }
  return normalized;
}

export function validateEntityWrite(
  dto: object,
  schema: keyof typeof writeSchemas,
  update: boolean,
  required?: string,
  integers: string[] = [],
) {
  validateWrite(dto, writeSchemas[schema]);
  const values = dto as Record<string, unknown>;
  if (update && !Object.keys(dto).length) throw new BadRequestException('request body cannot be empty');
  if (required && (!update || values[required] !== undefined)) {
    const value = values[required];
    if (typeof value !== 'string' || !value.trim()) {
      throw new BadRequestException(`${required} ${update ? 'cannot be empty' : 'is required'}`);
    }
  }
  for (const field of integers) {
    const value = values[field];
    if (value !== undefined && (!Number.isInteger(value) || Number(value) < 0)) {
      throw new BadRequestException(`${field} must be a non-negative integer`);
    }
  }
}

/** The domain selects its own delegate; this helper never selects a model. */
export async function ensureRelation(
  delegate: { findFirst(args: { where: { id: string; projectId: string; deletedAt: null }; select: { id: true } }): PromiseLike<unknown> },
  projectId: string,
  value: string | null | undefined,
  field: string,
) {
  if (value === undefined || value === null) return;
  const id = value.trim();
  if (!id) throw new BadRequestException(`${field} cannot be empty`);
  const row = await delegate.findFirst({ where: { id, projectId, deletedAt: null }, select: { id: true } });
  if (!row) throw new BadRequestException(`${field} must belong to the project`);
}

export async function ensureActiveProject(
  delegate: { findFirst(args: { where: { id: string; deletedAt: null }; select: { id: true } }): PromiseLike<unknown> },
  projectId: string,
) {
  const project = await delegate.findFirst({ where: { id: projectId, deletedAt: null }, select: { id: true } });
  if (!project) throw new NotFoundException(`Project ${projectId} not found`);
}

export function assertNonEmptyBody(dto: object | undefined) {
  if (!dto || Object.keys(dto).length === 0) throw new BadRequestException('request body cannot be empty');
}

export function assertNonNegativeInteger(value: number | undefined, field: string) {
  if (value !== undefined && (!Number.isInteger(value) || value < 0)) throw new BadRequestException(`${field} must be a non-negative integer`);
}
