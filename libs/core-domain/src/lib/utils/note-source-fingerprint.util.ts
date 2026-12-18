import type { DomainFrontmatter } from '../entities/domain-frontmatter';

/**
 * Puts the keys of every object in order and lets `toJSON` (dates) run, so that the same data
 * always serializes to the same text, before or after a trip through JSON.
 */
function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(canonicalize);
  }
  if (value !== null && typeof value === 'object') {
    const withToJson = value as { toJSON?: () => unknown };
    if (typeof withToJson.toJSON === 'function') {
      return canonicalize(withToJson.toJSON());
    }
    const record = value as Record<string, unknown>;
    const ordered: Record<string, unknown> = {};
    for (const key of Object.keys(record).sort()) {
      const entry = canonicalize(record[key]);
      if (entry !== undefined) {
        ordered[key] = entry;
      }
    }
    return ordered;
  }
  return value;
}

/**
 * The text whose hash tells whether a note changed since its last publication.
 *
 * It covers the content and the frontmatter, because both shape the published page. The plugin
 * and the server must build it with this function: they compare the two hashes.
 */
export function buildNoteSourceFingerprintInput(
  content: string,
  frontmatter: Partial<DomainFrontmatter> | undefined
): string {
  return JSON.stringify({
    content,
    frontmatter: {
      flat: canonicalize(frontmatter?.flat ?? {}),
      tags: canonicalize(frontmatter?.tags ?? []),
    },
  });
}
