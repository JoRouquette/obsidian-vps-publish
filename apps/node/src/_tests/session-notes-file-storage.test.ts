import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import type { PublishableNote } from '@core-domain';

import { SessionNotesFileStorage } from '../infra/filesystem/session-notes-file.storage';
import { StagingManager } from '../infra/filesystem/staging-manager';

describe('SessionNotesFileStorage - lifetime of the raw notes', () => {
  let tmp: string;
  let contentRoot: string;
  let assetsRoot: string;
  let storage: SessionNotesFileStorage;
  let staging: StagingManager;

  const note = (noteId: string): PublishableNote =>
    ({
      noteId,
      title: noteId,
      content: 'c',
      publishedAt: new Date('2026-12-01T10:00:00Z'),
    }) as unknown as PublishableNote;

  const exists = async (target: string) =>
    fs
      .access(target)
      .then(() => true)
      .catch(() => false);

  beforeEach(async () => {
    tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'session-notes-'));
    contentRoot = path.join(tmp, 'content');
    assetsRoot = path.join(tmp, 'assets');
    await fs.mkdir(contentRoot, { recursive: true });
    storage = new SessionNotesFileStorage(contentRoot);
    staging = new StagingManager(contentRoot, assetsRoot);
  });

  afterEach(async () => {
    await fs.rm(tmp, { recursive: true, force: true });
  });

  it('keeps the raw notes outside the staging directory', async () => {
    await storage.append('s1', [note('n1')]);

    expect(await exists(path.join(staging.contentStagingPath('s1'), '_raw-notes'))).toBe(false);
    expect(
      await exists(path.join(contentRoot, '.session-notes', 's1', '_raw-notes', 'n1.json'))
    ).toBe(true);
  });

  it('keeps the raw notes and the cleanup rules when the staging is wiped', async () => {
    await storage.append('s1', [note('n1'), note('n2')]);
    await storage.saveCleanupRules('s1', []);

    await fs.rm(staging.contentStagingPath('s1'), { recursive: true, force: true });
    await fs.mkdir(staging.contentStagingPath('s1'), { recursive: true });

    const loaded = await storage.loadAll('s1');
    expect(loaded.map((n) => n.noteId).sort()).toEqual(['n1', 'n2']);
    expect(await storage.loadCleanupRules('s1')).toEqual([]);
  });

  it('still reads the notes an older version stored inside the staging directory', async () => {
    const legacyDir = path.join(staging.contentStagingPath('s1'), '_raw-notes');
    await fs.mkdir(legacyDir, { recursive: true });
    await fs.writeFile(
      path.join(legacyDir, 'old.json'),
      JSON.stringify({ noteId: 'old', title: 'old', content: 'c', publishedAt: null }),
      'utf8'
    );
    await fs.writeFile(
      path.join(staging.contentStagingPath('s1'), '_cleanup-rules.json'),
      JSON.stringify([{ id: 'r1' }]),
      'utf8'
    );

    expect((await storage.loadAll('s1')).map((n) => n.noteId)).toEqual(['old']);
    expect(await storage.loadCleanupRules('s1')).toEqual([{ id: 'r1' }]);
  });

  it('clear removes the notes wherever they were stored', async () => {
    await storage.append('s1', [note('n1')]);
    await storage.saveCleanupRules('s1', []);
    const legacyDir = path.join(staging.contentStagingPath('s1'), '_raw-notes');
    await fs.mkdir(legacyDir, { recursive: true });
    await fs.writeFile(path.join(legacyDir, 'old.json'), '{}', 'utf8');

    await storage.clear('s1');

    expect(await storage.loadAll('s1')).toEqual([]);
    expect(await storage.loadCleanupRules('s1')).toEqual([]);
    expect(await exists(path.join(contentRoot, '.session-notes', 's1'))).toBe(false);
  });

  it('discarding an aborted session also removes its raw notes', async () => {
    await storage.append('s1', [note('n1')]);

    await staging.discardSession('s1');

    expect(await storage.loadAll('s1')).toEqual([]);
    expect(await exists(path.join(contentRoot, '.session-notes', 's1'))).toBe(false);
  });

  describe('a session that straddles the update', () => {
    const writeLegacyNote = async (noteId: string, title: string) => {
      const legacyDir = path.join(staging.contentStagingPath('s1'), '_raw-notes');
      await fs.mkdir(legacyDir, { recursive: true });
      await fs.writeFile(
        path.join(legacyDir, `${noteId}.json`),
        JSON.stringify({ noteId, title, content: 'c', publishedAt: null }),
        'utf8'
      );
    };

    it('merges the notes of both locations, the new one winning on the same note', async () => {
      await writeLegacyNote('old', 'old title');
      await writeLegacyNote('shared', 'legacy title');
      await storage.append('s1', [{ ...note('shared'), title: 'new title' }, note('fresh')]);

      const loaded = await storage.loadAll('s1');

      expect(loaded.map((n) => n.noteId).sort()).toEqual(['fresh', 'old', 'shared']);
      expect(loaded.find((n) => n.noteId === 'shared')?.title).toBe('new title');
    });

    it('leaves no temporary file behind once the notes are migrated', async () => {
      await writeLegacyNote('old', 'old title');
      await storage.append('s1', [note('fresh')]);

      await storage.loadAll('s1');

      const names = await fs.readdir(path.join(contentRoot, '.session-notes', 's1', '_raw-notes'));
      expect(names.sort()).toEqual(['fresh.json', 'old.json']);
    });

    it('never leaves a partial note at its final name when the copy fails', async () => {
      await writeLegacyNote('old', 'old title');
      const copy = jest.spyOn(fs, 'copyFile').mockRejectedValueOnce(new Error('disk full'));

      await expect(storage.loadAll('s1')).rejects.toThrow('disk full');
      copy.mockRestore();

      const dir = path.join(contentRoot, '.session-notes', 's1', '_raw-notes');
      expect(await fs.readdir(dir)).toEqual([]);
      expect((await storage.loadAll('s1')).map((n) => n.noteId)).toEqual(['old']);
    });

    it('ignores any leftover non-json file next to the notes', async () => {
      await writeLegacyNote('old', 'old title');
      const dir = path.join(contentRoot, '.session-notes', 's1', '_raw-notes');
      await fs.mkdir(dir, { recursive: true });
      await fs.writeFile(path.join(dir, 'old.json.tmp'), '{"noteId": "old", "ti', 'utf8');

      const loaded = await storage.loadAll('s1');

      expect(loaded.map((n) => n.noteId)).toEqual(['old']);
      expect(loaded[0].title).toBe('old title');
    });

    it('migrates the older notes so that they survive the wipe of the staging', async () => {
      await writeLegacyNote('old', 'old title');
      await fs.writeFile(
        path.join(staging.contentStagingPath('s1'), '_cleanup-rules.json'),
        JSON.stringify([{ id: 'r1' }]),
        'utf8'
      );
      await storage.append('s1', [note('fresh')]);

      await storage.loadAll('s1');
      await fs.rm(staging.contentStagingPath('s1'), { recursive: true, force: true });

      expect((await storage.loadAll('s1')).map((n) => n.noteId).sort()).toEqual(['fresh', 'old']);
      expect(await storage.loadCleanupRules('s1')).toEqual([{ id: 'r1' }]);
    });
  });
});
