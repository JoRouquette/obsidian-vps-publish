/**
 * Identifiers (note id, session id) are used as a single path segment. They are restricted to a
 * short, inert alphabet so they can never carry a separator, a dot segment or a control character.
 * Plugin-generated ids are UUIDs, which this pattern accepts.
 */
export const SAFE_ID_MAX_LENGTH = 128;

export const SAFE_ID_PATTERN = /^[A-Za-z0-9_-]+$/;

export function isSafeId(value: string): boolean {
  return value.length > 0 && value.length <= SAFE_ID_MAX_LENGTH && SAFE_ID_PATTERN.test(value);
}

export function assertSafeId(value: string, label: string): string {
  if (!isSafeId(value)) {
    throw new Error(`Invalid ${label}`);
  }
  return value;
}
