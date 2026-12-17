import type { PublishableNote } from '@core-domain';

import type { ResentNoteInfo } from './filter-unchanged-notes.util';

/** Time spent running the Dataview blocks of one note (wall time, notes run concurrently). */
export interface DataviewNoteTiming {
  vaultPath: string;
  blockCount: number;
  durationMs: number;
}

/** First 8 characters of a hash, enough to compare two runs by eye. */
export function shortHash(hash?: string): string {
  return hash ? hash.slice(0, 8) : '-';
}

/** JSON written next to the plugin so that two publications can be compared. */
export function buildResentNotesDump(runId: string, resentNotes: ResentNoteInfo[]): string {
  const notes = [...resentNotes].sort((a, b) =>
    (a.vaultPath ?? '').localeCompare(b.vaultPath ?? '')
  );
  return JSON.stringify({ runId, count: notes.length, notes }, null, 2);
}

/**
 * Picks the smallest notes (by size in bytes) whose hash changed. Their content is saved so
 * that two runs can be diffed to find the text that changes. Notes without a path are skipped.
 */
export function pickSmallestResentNotes(
  notesToUpload: PublishableNote[],
  resentNotes: ResentNoteInfo[],
  limit: number
): PublishableNote[] {
  const sizeByPath = new Map<string, number>();
  for (const info of resentNotes) {
    if (info.reason === 'hash-changed' && info.vaultPath) {
      sizeByPath.set(info.vaultPath, info.size);
    }
  }
  return notesToUpload
    .filter((note) => note.vaultPath && sizeByPath.has(note.vaultPath))
    .sort((a, b) => (sizeByPath.get(a.vaultPath) ?? 0) - (sizeByPath.get(b.vaultPath) ?? 0))
    .slice(0, limit);
}

const DIAGNOSTIC_FILE_PATTERN = /^[0-9a-f]{8}-(resent-notes\.json|note-\d+\.md)$/i;

/**
 * Files written by an earlier run that can be deleted. Only files named like the ones the
 * plugin writes are returned, and the files of the current run are kept. The adapter may
 * return full paths or bare names, so only the last segment is checked.
 */
export function listStaleDiagnosticFiles(files: string[], currentRunPrefix: string): string[] {
  return files.filter((file) => {
    const name = file.split(/[\\/]/).pop() ?? '';
    return DIAGNOSTIC_FILE_PATTERN.test(name) && !name.startsWith(`${currentRunPrefix}-`);
  });
}
