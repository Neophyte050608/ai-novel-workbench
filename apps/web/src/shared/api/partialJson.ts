type ReadResult = { value: unknown; end: number; complete: boolean };

/** Reads a JSON prefix for display. Final payload validation belongs to the API. */
export function readPartialJson(text: string): unknown {
  const start = text.indexOf('{');
  if (start < 0) return {};
  return readValue(text, start).value;
}

function skipSpace(text: string, start: number) {
  let index = start;
  while (/\s/.test(text[index] ?? '') && index < text.length) index++;
  return index;
}

function readString(text: string, start: number): ReadResult {
  let value = '';
  let index = start + 1;
  const escapes: Record<string, string> = { '"': '"', '\\': '\\', '/': '/', n: '\n', r: '\r', t: '\t', b: '\b', f: '\f' };
  while (index < text.length) {
    const char = text[index++];
    if (char === '"') return { value, end: index, complete: true };
    if (char !== '\\') {
      value += char;
      continue;
    }
    if (index >= text.length) break;
    const escaped = text[index++];
    if (escaped === 'u') {
      const hex = text.slice(index, index + 4);
      if (!/^[0-9a-fA-F]{4}$/.test(hex)) break;
      value += String.fromCharCode(parseInt(hex, 16));
      index += 4;
    } else {
      value += escapes[escaped] ?? escaped;
    }
  }
  // Do not render a dangling UTF-16 high surrogate before the next chunk arrives.
  if (/[\uD800-\uDBFF]$/.test(value)) value = value.slice(0, -1);
  return { value, end: index, complete: false };
}

function readValue(text: string, start: number): ReadResult {
  let index = skipSpace(text, start);
  if (text[index] === '"') return readString(text, index);
  if (text[index] === '{') {
    const value: Record<string, unknown> = {};
    index++;
    while (index < text.length) {
      index = skipSpace(text, index);
      if (text[index] === '}') return { value, end: index + 1, complete: true };
      if (text[index] !== '"') break;
      const key = readString(text, index);
      index = skipSpace(text, key.end);
      if (!key.complete || text[index] !== ':') break;
      const item = readValue(text, index + 1);
      if (item.value !== undefined) Object.defineProperty(value, String(key.value), { value: item.value, enumerable: true, configurable: true });
      index = skipSpace(text, item.end);
      if (!item.complete) break;
      if (text[index] === '}') return { value, end: index + 1, complete: true };
      if (text[index] !== ',') break;
      index++;
    }
    return { value, end: index, complete: false };
  }
  if (text[index] === '[') {
    const value: unknown[] = [];
    index++;
    while (index < text.length) {
      index = skipSpace(text, index);
      if (text[index] === ']') return { value, end: index + 1, complete: true };
      const item = readValue(text, index);
      if (item.value !== undefined) value.push(item.value);
      index = skipSpace(text, item.end);
      if (!item.complete) break;
      if (text[index] === ']') return { value, end: index + 1, complete: true };
      if (text[index] !== ',') break;
      index++;
    }
    return { value, end: index, complete: false };
  }
  const token = text.slice(index).match(/^(?:true|false|null|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)/)?.[0];
  if (!token) return { value: undefined, end: index, complete: false };
  const end = index + token.length;
  if (end === text.length) return { value: undefined, end, complete: false };
  return { value: JSON.parse(token), end, complete: true };
}
