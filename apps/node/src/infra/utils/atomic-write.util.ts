import { randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';

/**
 * Copies a file over the target in one rename. A target that shares its inode with another file
 * (hard link) is replaced, never modified in place.
 */
export async function copyFileAtomic(source: string, filePath: string): Promise<void> {
  const temporary = `${filePath}.${randomUUID()}.tmp`;
  try {
    await fs.copyFile(source, temporary);
    await fs.rename(temporary, filePath);
  } catch (error) {
    await fs.rm(temporary, { force: true }).catch(() => undefined);
    throw error;
  }
}

/**
 * Writes a file so that a reader (or a restart after a crash) sees either the previous content
 * or the new one, never a truncated file: the data goes to a temporary file of the same folder,
 * which then replaces the target in one rename. The temporary name does not end with `.json`,
 * so the listings that look for `*.json` ignore it.
 */
export async function writeFileAtomic(filePath: string, data: string): Promise<void> {
  const temporary = `${filePath}.${randomUUID()}.tmp`;
  try {
    await fs.writeFile(temporary, data, 'utf8');
    await fs.rename(temporary, filePath);
  } catch (error) {
    await fs.rm(temporary, { force: true }).catch(() => undefined);
    throw error;
  }
}
