import { LlmMessage, LlmToolCall, LlmToolChoice, LlmToolDefinition } from '../types/llm-provider.types';

export function serializeOpenAiMessages(messages: LlmMessage[]): Record<string, unknown>[] {
  return messages.map((message) => {
    if (message.role === 'assistant' && message.toolCalls && message.toolCalls.length > 0) {
      return {
        role: 'assistant',
        content: message.content.length > 0 ? message.content : null,
        tool_calls: message.toolCalls.map((call) => ({
          id: call.id,
          type: 'function',
          function: {
            name: call.name,
            arguments: call.argumentsJson,
          },
        })),
      };
    }
    if (message.role === 'tool') {
      return {
        role: 'tool',
        tool_call_id: message.toolCallId ?? '',
        ...(message.toolName ? { name: message.toolName } : {}),
        content: message.content,
      };
    }
    return {
      role: message.role,
      content: message.content,
    };
  });
}

export function buildOpenAiToolFields(
  tools?: LlmToolDefinition[],
  toolChoice?: LlmToolChoice,
): Record<string, unknown> {
  if (!tools || tools.length === 0) {
    return {};
  }
  const serializedTools = tools.map((tool) => ({
    type: 'function',
    function: {
      name: tool.name,
      description: tool.description,
      parameters: tool.parameters,
    },
  }));
  if (!toolChoice) {
    return { tools: serializedTools };
  }
  const serializedChoice = typeof toolChoice === 'string'
    ? toolChoice
    : { type: 'function', function: { name: toolChoice.name } };
  return {
    tools: serializedTools,
    tool_choice: serializedChoice,
  };
}

export function extractOpenAiToolCalls(response: unknown): LlmToolCall[] | undefined {
  if (!response || typeof response !== 'object') return undefined;
  const choices = (response as { choices?: Array<{ message?: { tool_calls?: unknown } }> }).choices;
  const rawCalls = choices?.[0]?.message?.tool_calls;
  if (!Array.isArray(rawCalls) || rawCalls.length === 0) return undefined;

  const calls: LlmToolCall[] = [];
  rawCalls.forEach((raw, index) => {
    if (!raw || typeof raw !== 'object') return;
    const item = raw as { id?: unknown; function?: { name?: unknown; arguments?: unknown } };
    const name = typeof item.function?.name === 'string' ? item.function.name.trim() : '';
    if (!name) return;
    const id = typeof item.id === 'string' && item.id.trim().length > 0 ? item.id.trim() : `call_${index}`;
    const rawArgs = item.function?.arguments;
    const argumentsJson = typeof rawArgs === 'string'
      ? rawArgs
      : rawArgs && typeof rawArgs === 'object'
        ? JSON.stringify(rawArgs)
        : '{}';
    calls.push({ id, name, argumentsJson });
  });
  return calls.length > 0 ? calls : undefined;
}

export class OpenAiStreamToolCallAccumulator {
  private readonly pending = new Map<number, { id: string; name: string; argumentsJson: string }>();

  pushDelta(rawDeltaToolCalls: unknown): void {
    if (!Array.isArray(rawDeltaToolCalls)) return;
    rawDeltaToolCalls.forEach((entry, fallbackIndex) => {
      if (!entry || typeof entry !== 'object') return;
      const item = entry as {
        index?: unknown;
        id?: unknown;
        function?: { name?: unknown; arguments?: unknown };
      };
      const index = typeof item.index === 'number' && Number.isInteger(item.index) && item.index >= 0
        ? item.index
        : fallbackIndex;
      const existing = this.pending.get(index) ?? { id: `call_${index}`, name: '', argumentsJson: '' };
      if (typeof item.id === 'string' && item.id.trim().length > 0) {
        existing.id = item.id.trim();
      }
      if (typeof item.function?.name === 'string' && item.function.name.length > 0) {
        existing.name += item.function.name;
      }
      if (typeof item.function?.arguments === 'string' && item.function.arguments.length > 0) {
        existing.argumentsJson += item.function.arguments;
      }
      this.pending.set(index, existing);
    });
  }

  flush(): LlmToolCall[] {
    const calls = [...this.pending.entries()]
      .sort(([a], [b]) => a - b)
      .map(([, value]) => ({
        id: value.id,
        name: value.name.trim(),
        argumentsJson: value.argumentsJson.length > 0 ? value.argumentsJson : '{}',
      }))
      .filter((call) => call.name.length > 0);
    this.pending.clear();
    return calls;
  }
}

export function safeParseToolArgumentsObject(argumentsJson: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(argumentsJson || '{}');
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    // fall through
  }
  return {};
}
