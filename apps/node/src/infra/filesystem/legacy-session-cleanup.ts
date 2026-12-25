import { promises as fs } from 'node:fs';
import path from 'node:path';

import type { LoggerPort } from '@core-domain';

export const LEGACY_SESSION_FILE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.json$/i;

/**
 * Older versions stored session files at the root of the content folder, which is served on
 * /content. They are no longer read, so they are removed at startup. Only a file named after a
 * UUID whose JSON is a session carrying that same id is deleted: the manifest, the search index
 * and the content version are left alone. Never throws.
 */
export async function removeLegacySessionFiles(
  contentRoot: string,
  logger?: Pick<LoggerPort, 'info' | 'warn'>
): Promise<number> {
  let removed = 0;

  try {
    const entries = await fs.readdir(contentRoot, { withFileTypes: true });

    for (const entry of entries) {
      if (!entry.isFile() || !LEGACY_SESSION_FILE.test(entry.name)) continue;

      const filePath = path.join(contentRoot, entry.name);
      try {
        const parsed = JSON.parse(await fs.readFile(filePath, 'utf-8')) as {
          id?: unknown;
          notesPlanned?: unknown;
        };
        const id = entry.name.replace(/\.json$/i, '');
        if (parsed.id === id && 'notesPlanned' in parsed) {
          await fs.rm(filePath, { force: true });
          removed++;
        }
      } catch {
        // Not a readable session file: leave it where it is.
      }
    }
  } catch (err: unknown) {
    if ((err as { code?: string } | undefined)?.code !== 'ENOENT') {
      logger?.warn('Could not scan the content root for legacy session files', { error: err });
    }
    return removed;
  }

  if (removed > 0) {
    logger?.info('Removed legacy session files from the content root', { count: removed });
  }
  return removed;
}
