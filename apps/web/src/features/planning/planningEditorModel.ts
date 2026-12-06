import type { ChapterPlan } from './types';

/** JSON values must survive editing unrelated fields without changing type. */
export function planFormValues(plan: Partial<ChapterPlan>) {
  return { ...plan, constraints: plan.constraints == null ? '' : typeof plan.constraints === 'string' ? plan.constraints : JSON.stringify(plan.constraints, null, 2) };
}
