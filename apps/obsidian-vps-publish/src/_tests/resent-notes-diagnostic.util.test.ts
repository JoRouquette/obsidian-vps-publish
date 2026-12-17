import type { PublishableNote } from '@core-domain/entities/publishable-note';

import type { ResentNoteInfo } from '../lib/utils/filter-unchanged-notes.util';
import {
  buildResentNotesDump,
  listStaleDiagnosticFiles,
  pickSmallestResentNotes,
  shortHash,
} from '../lib/utils/resent-notes-diagnostic.util';

function note(vaultPath: string, content: string): PublishableNote {
  return { vaultPath, content } as unknown as PublishableNote;
}

describe('shortHash', () => {
  it('keeps the first 8 characters', () => {
    expect(shortHash('0123456789abcdef')).toBe('01234567');
  });

  it('returns a dash when there is no hash', () => {
    expect(shortHash(undefined)).toBe('-');
  });
});

describe('buildResentNotesDump', () => {
  it('lists every re-sent note sorted by vault path, with the run id and the count', () => {
    const resent: ResentNoteInfo[] = [
      {
        vaultPath: 'b.md',
        reason: 'hash-changed',
        size: 10,
        currentHash: 'c2',
        existingHash: 'e2',
      },
      { vaultPath: 'a.md', reason: 'new', size: 5 },
    ];

    const dump = JSON.parse(buildResentNotesDump('run-1', resent));

    expect(dump.runId).toBe('run-1');
    expect(dump.count).toBe(2);
    expect(dump.notes.map((n: ResentNoteInfo) => n.vaultPath)).toEqual(['a.md', 'b.md']);
    expect(dump.notes[1]).toEqual(resent[0]);
  });
});

describe('pickSmallestResentNotes', () => {
  const resent: ResentNoteInfo[] = [
    { vaultPath: 'big.md', reason: 'hash-changed', size: 100 },
    { vaultPath: 'small.md', reason: 'hash-changed', size: 1 },
    { vaultPath: 'mid.md', reason: 'hash-changed', size: 10 },
    { vaultPath: 'fresh.md', reason: 'new', size: 2 },
  ];
  const notes = [
    note('big.md', 'b'.repeat(100)),
    note('small.md', 's'),
    note('mid.md', 'm'.repeat(10)),
    note('fresh.md', 'ff'),
  ];

  it('returns the smallest notes whose hash changed, smallest first', () => {
    const picked = pickSmallestResentNotes(notes, resent, 2);

    expect(picked.map((n) => n.vaultPath)).toEqual(['small.md', 'mid.md']);
  });

  it('ignores notes that are new (nothing to compare against)', () => {
    const picked = pickSmallestResentNotes(notes, resent, 10);

    expect(picked.map((n) => n.vaultPath)).not.toContain('fresh.md');
  });
});

describe('edge cases', () => {
  it('shortHash handles an empty hash and a short hash', () => {
    expect(shortHash('')).toBe('-');
    expect(shortHash('abc')).toBe('abc');
  });

  it('pickSmallestResentNotes ranks by size in bytes, not by characters', () => {
    const resent: ResentNoteInfo[] = [
      { vaultPath: 'accents.md', reason: 'hash-changed', size: 6 },
      { vaultPath: 'ascii.md', reason: 'hash-changed', size: 4 },
    ];
    const notes = [note('accents.md', 'ééé'), note('ascii.md', 'abcd')];

    const picked = pickSmallestResentNotes(notes, resent, 2);

    expect(picked.map((n) => n.vaultPath)).toEqual(['ascii.md', 'accents.md']);
  });

  it('pickSmallestResentNotes returns nothing for a limit of 0 or an empty list', () => {
    const resent: ResentNoteInfo[] = [{ vaultPath: 'a.md', reason: 'hash-changed', size: 1 }];

    expect(pickSmallestResentNotes([note('a.md', 'x')], resent, 0)).toEqual([]);
    expect(pickSmallestResentNotes([], resent, 3)).toEqual([]);
  });

  it('survives a re-sent note without a vault path', () => {
    const resent = [
      { vaultPath: undefined, reason: 'new', size: 1 },
      { vaultPath: 'a.md', reason: 'hash-changed', size: 2 },
    ] as unknown as ResentNoteInfo[];

    expect(() => buildResentNotesDump('run', resent)).not.toThrow();
    expect(pickSmallestResentNotes([note('a.md', 'xx'), note('', 'y')], resent, 5)).toHaveLength(1);
  });
});

describe('listStaleDiagnosticFiles', () => {
  const dir = '.obsidian/plugins/vps-publish/performance-debug';

  it('returns the files of earlier runs and keeps the current run', () => {
    const files = [
      `${dir}/aaaaaaaa-resent-notes.json`,
      `${dir}/aaaaaaaa-note-1.md`,
      `${dir}/bbbbbbbb-resent-notes.json`,
      `${dir}/bbbbbbbb-note-2.md`,
    ];

    expect(listStaleDiagnosticFiles(files, 'bbbbbbbb')).toEqual([
      `${dir}/aaaaaaaa-resent-notes.json`,
      `${dir}/aaaaaaaa-note-1.md`,
    ]);
  });

  it('never returns a file the plugin did not write', () => {
    const files = [`${dir}/notes-de-john.md`, `${dir}/readme.txt`, `${dir}/aaaaaaaa-extra.md`];

    expect(listStaleDiagnosticFiles(files, 'bbbbbbbb')).toEqual([]);
  });

  it('accepts bare names as well as full paths, and Windows separators', () => {
    expect(listStaleDiagnosticFiles(['aaaaaaaa-note-3.md'], 'bbbbbbbb')).toEqual([
      'aaaaaaaa-note-3.md',
    ]);
    expect(listStaleDiagnosticFiles(['x\\y\\aaaaaaaa-resent-notes.json'], 'bbbbbbbb')).toEqual([
      'x\\y\\aaaaaaaa-resent-notes.json',
    ]);
  });

  it('does not match a run id found only in a parent folder name', () => {
    expect(listStaleDiagnosticFiles(['bbbbbbbb-folder/readme.md'], 'cccccccc')).toEqual([]);
  });
});
