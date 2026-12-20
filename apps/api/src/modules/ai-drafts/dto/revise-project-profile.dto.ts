import type { AiToolMode } from '@ai-novel/shared-types';

export class ReviseProjectProfileDto {
  intent?: 'revise' | 'reimagine';
  instruction!: string;
  fieldKeys!: string[];
  candidate?: Record<string, unknown>;
  providerId?: string;
  model?: string;
  temperature?: number;
  requestKey?: string;
  toolMode?: AiToolMode;
}
