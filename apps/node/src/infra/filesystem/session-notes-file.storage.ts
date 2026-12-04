import { randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';

import { type SessionNotesStoragePort } from '@core-application';
import { type LoggerPort } from '@core-domain';
import { type PublishableNote, type SanitizationRules } from '@core-domain';

import { writeFileAtomic } from '../utils/atomic-write.util';
import { resolveWithinRoot } from '../utils/path-utils.util';
import { assertSafeId } from '../utils/safe-id.util';

/**
 * Folder holding the raw notes and cleanup rules of a session.
 * It lives next to the staging (not inside it): the finalization wipes the staging while it
 * rebuilds the content, and an interrupted finalization must still find its notes on restart.
 * The session id is a single inert segment, and the folder is confined to `.session-notes`.
 */
export function sessionNotesRoot(contentRoot: string, sessionId: string): string {
  assertSafeId(sessionId, 'session id');
  return resolveWithinRoot(path.join(contentRoot, '.session-notes'), sessionId);
}

/** s.link errors that mean the file system has no hard links (not a real failure). */
const LINK_UNSUPPORTED = new Set(['EPERM', 'ENOTSUP', 'EOPNOTSUPP', 'ENOSYS', 'EMLINK']);

export class SessionNotesFileStorage implements SessionNotesStoragePort {
  constructor(
    private readonly contentRoot: string,
    private readonly logger?: LoggerPort
  ) {}

  private sessionDir(sessionId: string): string {
    return sessionNotesRoot(this.contentRoot, sessionId);
  }

  /** Where earlier versions kept the raw notes: inside the staging, wiped by the finalization. */
  private legacySessionDir(sessionId: string): string {
    assertSafeId(sessionId, 'session id');
    return resolveWithinRoot(path.join(this.contentRoot, '.staging'), sessionId);
  }

  private notesDir(sessionId: string): string {
    return resolveWithinRoot(this.sessionDir(sessionId), '_raw-notes');
  }

  private noteFilePath(sessionId: string, noteId: string): string {
    assertSafeId(noteId, 'note id');
    return resolveWithinRoot(this.notesDir(sessionId), `${noteId}.json`);
  }

  private cleanupRulesPath(sessionId: string): string {
    return resolveWithinRoot(this.sessionDir(sessionId), '_cleanup-rules.json');
  }

  private legacyNotesDir(sessionId: string): string {
    return resolveWithinRoot(this.legacySessionDir(sessionId), '_raw-notes');
  }

  private legacyCleanupRulesPath(sessionId: string): string {
    return resolveWithinRoot(this.legacySessionDir(sessionId), '_cleanup-rules.json');
  }
  async append(sessionId: string, notes: PublishableNote[]): Promise<void> {
    if (!notes.length) return;

    // All or nothing: every id is validated before the first write, so a bad id writes nothing.
    // If a write fails midway, the notes already written by this batch get their previous state
    // back (removed if new, old content if rewritten), then the original error is rethrown.
    const dir = this.notesDir(sessionId);
    const targets = notes.map((note) => this.noteFilePath(sessionId, note.noteId));
    await fs.mkdir(dir, { recursive: true });

    // Previous state of each note written so far: null when the file did not exist.
    const written: { filePath: string; previous: string | null }[] = [];
    try {
      for (const [index, note] of notes.entries()) {
        const filePath = targets[index];
        const previous = await this.readIfExists(filePath);
        const serializable = {
          ...note,
          publishedAt: note.publishedAt?.toISOString?.() ?? null,
        };
        // A failed atomic write leaves its target untouched, so only completed writes are recorded.
        await writeFileAtomic(filePath, JSON.stringify(serializable, null, 2));
        written.push({ filePath, previous });
      }
    } catch (error: unknown) {
      await this.rollback(sessionId, written);
      throw error;
    }

    this.logger?.debug('Persisted raw notes for session', {
      sessionId,
      count: notes.length,
      dir,
    });
  }

  /** Content of a file, or null when it does not exist. The old content stays in memory only. */
  private async readIfExists(filePath: string): Promise<string | null> {
    try {
      return await fs.readFile(filePath, 'utf8');
    } catch (err: unknown) {
      if ((err as { code?: string } | undefined)?.code === 'ENOENT') {
        return null;
      }
      throw err;
    }
  }

  /**
   * Gives the notes written by a failed batch their previous state, newest first. A note that
   * cannot be restored is logged and skipped: the other notes are still tried, and the caller
   * keeps the original error.
   */
  private async rollback(
    sessionId: string,
    written: { filePath: string; previous: string | null }[]
  ): Promise<void> {
    for (const { filePath, previous } of [...written].reverse()) {
      try {
        if (previous === null) {
          await fs.rm(filePath, { force: true });
        } else {
          await writeFileAtomic(filePath, previous);
        }
      } catch (error: unknown) {
        this.logger?.error('Failed to roll back a raw note of a failed batch', {
          sessionId,
          filePath,
          error,
        });
      }
    }
  }

  async loadAll(sessionId: string): Promise<PublishableNote[]> {
    const dir = this.notesDir(sessionId);

    // A session that started before the notes moved out of the staging may still have some there.
    await this.migrateLegacyFiles(sessionId);

    try {
      return await this.readNotes(sessionId, dir);
    } catch (err: unknown) {
      const code = (err as { code?: string } | undefined)?.code;
      if (code === 'ENOENT') {
        this.logger?.warn('No raw notes found for session', { sessionId, dir });
        return [];
      }

      this.logger?.error('Failed to load raw notes', { sessionId, dir, error: err });
      throw err;
    }
  }

  /**
   * Copies the notes and the cleanup rules of the older location into the new one, so that they
   * survive the wipe of the staging. A file already present in the new location wins: it is the
   * more recent upload.
   */
  private async migrateLegacyFiles(sessionId: string): Promise<void> {
    const legacyDir = this.legacyNotesDir(sessionId);
    let entries: string[];
    try {
      entries = (await fs.readdir(legacyDir)).filter((entry) => entry.endsWith('.json'));
    } catch (err: unknown) {
      if ((err as { code?: string } | undefined)?.code === 'ENOENT') {
        entries = [];
      } else {
        throw err;
      }
    }

    if (entries.length > 0) {
      const dir = this.notesDir(sessionId);
      await fs.mkdir(dir, { recursive: true });
      for (const entry of entries) {
        await this.copyIfMissing(path.join(legacyDir, entry), path.join(dir, entry));
      }
    }

    const legacyRules = this.legacyCleanupRulesPath(sessionId);
    try {
      await fs.access(legacyRules);
    } catch (err: unknown) {
      if ((err as { code?: string } | undefined)?.code === 'ENOENT') {
        return;
      }
      throw err;
    }
    const rules = this.cleanupRulesPath(sessionId);
    await fs.mkdir(path.dirname(rules), { recursive: true });
    await this.copyIfMissing(legacyRules, rules);
  }

  /**
   * Copies a file without ever leaving a partial one at the destination: the copy goes to a
   * temporary name first, then is linked into place. The link fails when the destination exists,
   * so a newer file is never overwritten.
   */
  private async copyIfMissing(from: string, to: string): Promise<void> {
    // Already migrated (or newer): nothing to copy, and no need to read the old file again.
    if (await this.exists(to)) {
      return;
    }

    const temporary = `${to}.${randomUUID()}.tmp`;
    try {
      await fs.copyFile(from, temporary);
      try {
        await fs.link(temporary, to);
      } catch (err: unknown) {
        const code = (err as { code?: string } | undefined)?.code;
        if (code === 'EEXIST') {
          return;
        }
        if (!code || !LINK_UNSUPPORTED.has(code)) {
          throw err;
        }
        // This file system has no hard links: a rename is as atomic, and the check keeps the
        // rule that a file already in place is never replaced.
        if (await this.exists(to)) {
          return;
        }
        await fs.rename(temporary, to);
      }
    } finally {
      // Best effort: a leftover temporary file is harmless (not a .json) and removed by clear().
      await fs.rm(temporary, { force: true }).catch(() => undefined);
    }
  }

  private async exists(target: string): Promise<boolean> {
    try {
      await fs.access(target);
      return true;
    } catch {
      return false;
    }
  }

  private async readNotes(sessionId: string, dir: string): Promise<PublishableNote[]> {
    const entries = await fs.readdir(dir);
    const notes: PublishableNote[] = [];

    for (const entry of entries) {
      if (!entry.endsWith('.json')) continue;
      const raw = await fs.readFile(path.join(dir, entry), 'utf8');
      const parsed = JSON.parse(raw);
      notes.push({
        ...parsed,
        publishedAt: parsed.publishedAt ? new Date(parsed.publishedAt) : new Date(),
      });
    }

    this.logger?.debug('Loaded raw notes for session', {
      sessionId,
      count: notes.length,
      dir,
    });

    return notes;
  }

  async clear(sessionId: string): Promise<void> {
    const dir = sessionNotesRoot(this.contentRoot, sessionId);
    await fs.rm(dir, { recursive: true, force: true });
    await fs.rm(this.legacyNotesDir(sessionId), { recursive: true, force: true });
    await fs.rm(this.legacyCleanupRulesPath(sessionId), { force: true });
    this.logger?.debug('Cleared raw notes storage', { sessionId, dir });
  }

  async saveCleanupRules(sessionId: string, rules: SanitizationRules[]): Promise<void> {
    const filePath = this.cleanupRulesPath(sessionId);
    const dir = path.dirname(filePath);
    await fs.mkdir(dir, { recursive: true });
    await writeFileAtomic(filePath, JSON.stringify(rules, null, 2));
    this.logger?.debug('Saved cleanup rules for session', {
      sessionId,
      count: rules.length,
      filePath,
    });
  }

  async loadCleanupRules(sessionId: string): Promise<SanitizationRules[]> {
    const filePath = this.cleanupRulesPath(sessionId);
    try {
      await this.migrateLegacyFiles(sessionId);
      const raw = await fs.readFile(filePath, 'utf8');
      const rules = JSON.parse(raw) as SanitizationRules[];
      this.logger?.debug('Loaded cleanup rules for session', {
        sessionId,
        count: rules.length,
        filePath,
      });
      return rules;
    } catch (err: unknown) {
      const code = (err as { code?: string } | undefined)?.code;
      if (code === 'ENOENT') {
        this.logger?.warn('No cleanup rules found for session', { sessionId, filePath });
        return [];
      }
      this.logger?.error('Failed to load cleanup rules', { sessionId, filePath, error: err });
      throw err;
    }
  }
}
