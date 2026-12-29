export function record(value: unknown, label: string): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`${label} must be an object`);
  }
  const prototype: unknown = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) throw new Error(`${label} must be a plain object`);
  return value as Record<string, unknown>;
}

export function keys(value: Record<string, unknown>, allowed: readonly string[]): void {
  if (Object.keys(value).some(key => !allowed.includes(key))) {
    throw new Error('Unexpected data fields');
  }
}

export function text(value: unknown, label: string, max: number, min = 0): string {
  if (typeof value !== 'string' || value.length < min || value.length > max) {
    throw new Error(`${label} must contain ${min} to ${max} characters`);
  }
  return value;
}

export function positiveInteger(value: unknown, label: string, max = Number.MAX_SAFE_INTEGER): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1 || value > max) {
    throw new Error(`${label} must be a positive safe integer`);
  }
  return value;
}

export function webURL(value: unknown): URL {
  const input = text(value, 'URL', 10000, 1);
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    throw new Error('Only absolute HTTP(S) URLs are allowed');
  }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
    throw new Error('Only HTTP(S) URLs without embedded credentials are allowed');
  }
  return url;
}

export function errorMessage(value: unknown): string {
  return value instanceof Error ? value.message.slice(0, 1000) : 'Unexpected operation failure';
}
