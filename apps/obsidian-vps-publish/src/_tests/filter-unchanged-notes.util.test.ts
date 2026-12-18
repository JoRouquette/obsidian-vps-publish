import type { PublishableNote } from '@core-domain/entities/publishable-note';
import { buildNoteSourceFingerprintInput } from '@core-domain/utils/note-source-fingerprint.util';

import { filterUnchangedNotes } from '../lib/utils/filter-unchanged-notes.util';

function createNote(params: {
  noteId: string;
  vaultPath: string;
  route: string;
  content: string;
  title?: string;
  frontmatter?: PublishableNote['frontmatter'];
  folderConfig?: Partial<PublishableNote['folderConfig']>;
}): PublishableNote {
  return {
    noteId: params.noteId,
    title: params.title ?? params.noteId,
    vaultPath: params.vaultPath,
    relativePath: 'note.md',
    content: params.content,
    frontmatter: params.frontmatter ?? { flat: {}, nested: {}, tags: [] },
    folderConfig: {
      id: 'folder-1',
      vaultFolder: 'notes',
      routeBase: '/notes',
      vpsId: 'vps-1',
      ignoredCleanupRuleIds: [],
      ...params.folderConfig,
    },
    routing: {
      slug: params.noteId,
      path: '/notes',
      fullPath: params.route,
      routeBase: '/notes',
    },
    eligibility: {
      isPublishable: true,
    },
    publishedAt: new Date('2026-03-26T00:00:00.000Z'),
    resolvedWikilinks: [],
    assets: [],
  };
}

/** The location of the notes that createNote builds, unless a test changes it. */
const location = {
  relativePath: 'note.md',
  folderConfig: {
    routeBase: '/notes',
    flattenTree: false,
    additionalFiles: [],
    ignoredCleanupRuleIds: [],
  },
};

/** What the hash service returns for a note with this content and no frontmatter. */
const h = (content: string) =>
  `hash:${buildNoteSourceFingerprintInput(content, { flat: {}, nested: {}, tags: [] }, location)}`;

const hashService = {
  computeHash: jest.fn(async (content: string) => `hash:${content}`),
};

describe('filterUnchangedNotes', () => {
  beforeEach(() => {
    hashService.computeHash.mockClear();
  });

  it('skips unchanged notes using authoritative vaultPath hashes', async () => {
    const notes = [
      createNote({
        noteId: 'a',
        vaultPath: 'notes/a.md',
        route: '/notes/a',
        content: 'same',
      }),
    ];

    const result = await filterUnchangedNotes({
      notes,
      existingSourceNoteHashesByVaultPath: {
        'notes/a.md': h('same'),
      },
      pipelineChanged: false,
      hashService,
    });

    expect(result).toEqual({
      notesToUpload: [],
      skippedCount: 1,
      applied: true,
      resentNotes: [],
    });
  });

  it('keeps changed notes when source hashes differ', async () => {
    const notes = [
      createNote({
        noteId: 'a',
        vaultPath: 'notes/a.md',
        route: '/notes/a',
        content: 'changed',
      }),
    ];

    const result = await filterUnchangedNotes({
      notes,
      existingSourceNoteHashesByVaultPath: {
        'notes/a.md': 'hash:old',
      },
      pipelineChanged: false,
      hashService,
    });

    expect(result.notesToUpload).toEqual(notes);
    expect(result.skippedCount).toBe(0);
    expect(result.applied).toBe(true);
  });

  it('supports mixed changed and unchanged notes', async () => {
    const unchanged = createNote({
      noteId: 'unchanged',
      vaultPath: 'notes/unchanged.md',
      route: '/notes/unchanged',
      content: 'same',
    });
    const changed = createNote({
      noteId: 'changed',
      vaultPath: 'notes/changed.md',
      route: '/notes/changed',
      content: 'new',
    });

    const result = await filterUnchangedNotes({
      notes: [unchanged, changed],
      existingSourceNoteHashesByVaultPath: {
        'notes/unchanged.md': h('same'),
        'notes/changed.md': 'hash:old',
      },
      pipelineChanged: false,
      hashService,
    });

    expect(result.notesToUpload).toEqual([changed]);
    expect(result.skippedCount).toBe(1);
    expect(result.applied).toBe(true);
  });

  it('treats duplicate-title notes across folders independently by vaultPath', async () => {
    const alpha = createNote({
      noteId: 'same-title-a',
      title: 'Same Title',
      vaultPath: 'alpha/index.md',
      route: '/alpha/same-title',
      content: 'same',
    });
    const beta = createNote({
      noteId: 'same-title-b',
      title: 'Same Title',
      vaultPath: 'beta/index.md',
      route: '/beta/same-title-2',
      content: 'changed',
    });

    const result = await filterUnchangedNotes({
      notes: [alpha, beta],
      existingSourceNoteHashesByVaultPath: {
        'alpha/index.md': h('same'),
        'beta/index.md': 'hash:old',
      },
      pipelineChanged: false,
      hashService,
    });

    expect(result.notesToUpload).toEqual([beta]);
    expect(result.skippedCount).toBe(1);
  });

  it('falls back safely when authoritative vaultPath hashes are unavailable', async () => {
    const notes = [
      createNote({
        noteId: 'a',
        vaultPath: 'notes/a.md',
        route: '/notes/a',
        content: 'same',
      }),
    ];

    const result = await filterUnchangedNotes({
      notes,
      existingSourceNoteHashesByVaultPath: {},
      pipelineChanged: false,
      hashService,
    });

    expect(result).toEqual({
      notesToUpload: notes,
      skippedCount: 0,
      applied: false,
      resentNotes: [],
    });
    expect(hashService.computeHash).not.toHaveBeenCalled();
  });

  it('falls back to upload when no authoritative vaultPath hash exists for a note', async () => {
    const notes = [
      createNote({
        noteId: 'a',
        vaultPath: 'notes/a.md',
        route: '/notes/a',
        content: 'same',
      }),
    ];

    const result = await filterUnchangedNotes({
      notes,
      existingSourceNoteHashesByVaultPath: {
        'notes/other.md': h('same'),
      },
      pipelineChanged: false,
      hashService,
    });

    expect(result.notesToUpload).toEqual(notes);
    expect(result.skippedCount).toBe(0);
    expect(result.applied).toBe(true);
  });
  describe('resentNotes diagnostic', () => {
    it('describes notes whose hash changed with both hashes and the size', async () => {
      const changed = createNote({
        noteId: 'c',
        vaultPath: 'notes/c.md',
        route: '/notes/c',
        content: 'new body',
      });

      const result = await filterUnchangedNotes({
        notes: [changed],
        existingSourceNoteHashesByVaultPath: { 'notes/c.md': 'hash:old' },
        pipelineChanged: false,
        hashService,
      });

      expect(result.resentNotes).toEqual([
        {
          vaultPath: 'notes/c.md',
          reason: 'hash-changed',
          size: Buffer.byteLength('new body', 'utf8'),
          currentHash: h('new body'),
          existingHash: 'hash:old',
        },
      ]);
    });

    it('describes notes with no known hash as new, without hashing them', async () => {
      const fresh = createNote({
        noteId: 'n',
        vaultPath: 'notes/n.md',
        route: '/notes/n',
        content: 'fresh',
      });

      const result = await filterUnchangedNotes({
        notes: [fresh],
        existingSourceNoteHashesByVaultPath: { 'notes/other.md': 'hash:x' },
        pipelineChanged: false,
        hashService,
      });

      expect(result.resentNotes).toEqual([
        { vaultPath: 'notes/n.md', reason: 'new', size: Buffer.byteLength('fresh', 'utf8') },
      ]);
      expect(hashService.computeHash).not.toHaveBeenCalled();
    });

    it('returns no diagnostic when the filter is not applied', async () => {
      const result = await filterUnchangedNotes({
        notes: [createNote({ noteId: 'a', vaultPath: 'a.md', route: '/a', content: 'x' })],
        existingSourceNoteHashesByVaultPath: { 'a.md': 'hash:x' },
        pipelineChanged: true,
        hashService,
      });

      expect(result.resentNotes).toEqual([]);
    });

    it('counts bytes, not characters, and keeps unchanged notes out of the list', async () => {
      const unchanged = createNote({
        noteId: 'u',
        vaultPath: 'notes/u.md',
        route: '/notes/u',
        content: 'same',
      });
      const changed = createNote({
        noteId: 'c',
        vaultPath: 'notes/c.md',
        route: '/notes/c',
        content: 'héllo €',
      });
      const fresh = createNote({
        noteId: 'n',
        vaultPath: 'notes/n.md',
        route: '/notes/n',
        content: 'new',
      });

      const result = await filterUnchangedNotes({
        notes: [unchanged, changed, fresh],
        existingSourceNoteHashesByVaultPath: {
          'notes/u.md': h('same'),
          'notes/c.md': 'hash:old',
        },
        pipelineChanged: false,
        hashService,
      });

      expect(result.resentNotes.map((n) => n.vaultPath)).toEqual(['notes/c.md', 'notes/n.md']);
      expect(result.resentNotes[0].size).toBe(10);
      expect(result.resentNotes).toHaveLength(result.notesToUpload.length);
      expect(result.skippedCount + result.resentNotes.length).toBe(3);
    });
  });

  describe('frontmatter', () => {
    const published = { flat: { statut: 'brouillon' }, nested: {}, tags: ['a'] };

    it('sends a note again when only its frontmatter changed', async () => {
      const note = createNote({
        noteId: 'a',
        vaultPath: 'notes/a.md',
        route: '/notes/a',
        content: 'same',
        frontmatter: { flat: { statut: 'publié' }, nested: {}, tags: ['a'] },
      });

      const result = await filterUnchangedNotes({
        notes: [note],
        existingSourceNoteHashesByVaultPath: {
          'notes/a.md': `hash:${buildNoteSourceFingerprintInput('same', published, location)}`,
        },
        pipelineChanged: false,
        hashService,
      });

      expect(result.notesToUpload).toEqual([note]);
      expect(result.skippedCount).toBe(0);
    });

    it('skips a note whose text and frontmatter are unchanged, whatever the key order', async () => {
      const note = createNote({
        noteId: 'a',
        vaultPath: 'notes/a.md',
        route: '/notes/a',
        content: 'same',
        frontmatter: { flat: { z: 1, statut: 'brouillon' }, nested: {}, tags: ['a'] },
      });

      const result = await filterUnchangedNotes({
        notes: [note],
        existingSourceNoteHashesByVaultPath: {
          'notes/a.md': `hash:${buildNoteSourceFingerprintInput(
            'same',
            {
              flat: { statut: 'brouillon', z: 1 },
              nested: {},
              tags: ['a'],
            },
            location
          )}`,
        },
        pipelineChanged: false,
        hashService,
      });

      expect(result.notesToUpload).toEqual([]);
      expect(result.skippedCount).toBe(1);
    });
  });

  describe('folder configuration', () => {
    const existing = (content = 'same') => ({
      'notes/a.md': `hash:${buildNoteSourceFingerprintInput(content, { flat: {}, nested: {}, tags: [] }, location)}`,
    });
    const run = (
      folderConfig: Parameters<typeof createNote>[0]['folderConfig'],
      relative?: string
    ) => {
      const note = createNote({
        noteId: 'a',
        vaultPath: 'notes/a.md',
        route: '/notes/a',
        content: 'same',
        folderConfig,
      });
      return filterUnchangedNotes({
        notes: [relative ? { ...note, relativePath: relative } : note],
        existingSourceNoteHashesByVaultPath: existing(),
        pipelineChanged: false,
        hashService,
      });
    };

    it('skips a note whose folder configuration is unchanged', async () => {
      expect((await run(undefined)).skippedCount).toBe(1);
    });

    it('sends a note again when the route base of its folder changed', async () => {
      const result = await run({ routeBase: '/nouvelle-base' });
      expect(result.notesToUpload).toHaveLength(1);
      expect(result.skippedCount).toBe(0);
    });

    it('sends a note again when its folder is now flattened', async () => {
      expect((await run({ flattenTree: true })).notesToUpload).toHaveLength(1);
    });

    it('sends a note again when its folder now ignores a cleanup rule', async () => {
      expect((await run({ ignoredCleanupRuleIds: ['rule-1'] })).notesToUpload).toHaveLength(1);
    });

    it('sends a note again when it moved inside its folder', async () => {
      expect((await run(undefined, 'Sous-dossier/note.md')).notesToUpload).toHaveLength(1);
    });

    it('does not send a note again for a display name change', async () => {
      expect((await run({ displayName: 'Autre nom' })).skippedCount).toBe(1);
    });
  });
});
