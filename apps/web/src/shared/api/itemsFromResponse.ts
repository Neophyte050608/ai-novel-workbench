export function isRecordValue(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object';
}

export function itemsFromResponse<T>(response: unknown): T[] {
  if (Array.isArray(response)) return response as T[];
  if (!isRecordValue(response)) return [];

  const items = response.items;
  if (Array.isArray(items)) return items as T[];

  const data = response.data;
  if (Array.isArray(data)) return data as T[];
  if (isRecordValue(data) && Array.isArray(data.items)) return data.items as T[];

  return [];
}
