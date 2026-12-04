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

  it('refuses an unsafe session id before it deletes anything', async () => {
    await fs.writeFile(path.join(contentRoot, 'marker.txt'), 'kept', 'utf8');

    const contentStaging = path.join(contentRoot, '.staging');
    const notesRoot = path.join(contentRoot, '.session-notes');
    await fs.mkdir(path.join(contentStaging, 'other'), { recursive: true });
    await fs.mkdir(path.join(notesRoot, 'other'), { recursive: true });

    for (const unsafe of ['..', '', '.', 'a/..', 'a/b']) {
      await expect(staging.discardSession(unsafe)).rejects.toThrow();
      await expect(staging.releaseStaging(unsafe)).rejects.toThrow();
    }

    expect(await exists(path.join(contentRoot, 'marker.txt'))).toBe(true);
    expect(await exists(path.join(contentStaging, 'other'))).toBe(true);
    expect(await exists(path.join(notesRoot, 'other'))).toBe(true);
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

    it('never leaves a partial note at its final name when the copy fails midway', async () => {
      await writeLegacyNote('old', 'old title');
      // The copy writes the beginning of the file, then dies: a copy straight to the final name
      // would leave this truncated note behind.
      const copy = jest.spyOn(fs, 'copyFile').mockImplementationOnce(async (_from, to) => {
        await fs.writeFile(String(to), '{"noteId": "old", "ti', 'utf8');
        throw new Error('disk full');
      });

      await expect(storage.loadAll('s1')).rejects.toThrow('disk full');
      copy.mockRestore();

      const dir = path.join(contentRoot, '.session-notes', 's1', '_raw-notes');
      expect(await fs.readdir(dir)).toEqual([]);
      expect((await storage.loadAll('s1')).map((n) => n.noteId)).toEqual(['old']);
    });

    it('falls back to a rename when the file system has no hard links', async () => {
      await writeLegacyNote('old', 'old title');
      const link = jest
        .spyOn(fs, 'link')
        .mockRejectedValueOnce(Object.assign(new Error('not permitted'), { code: 'EPERM' }));

      const loaded = await storage.loadAll('s1');
      link.mockRestore();

      expect(loaded.map((n) => n.noteId)).toEqual(['old']);
      const dir = path.join(contentRoot, '.session-notes', 's1', '_raw-notes');
      expect(await fs.readdir(dir)).toEqual(['old.json']);
    });

    it('does not copy again what has already been migrated', async () => {
      await writeLegacyNote('old', 'old title');
      await storage.loadAll('s1');
      const copy = jest.spyOn(fs, 'copyFile');

      await storage.loadAll('s1');
      await storage.loadCleanupRules('s1');
      const calls = copy.mock.calls.length;
      copy.mockRestore();

      expect(calls).toBe(0);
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

  describe('a batch that fails midway', () => {
    const notesDir = () => path.join(contentRoot, '.session-notes', 's1', '_raw-notes');

    const titled = (noteId: string, title: string): PublishableNote => ({
      ...note(noteId),
      title,
    });

    const listNotesDir = async () => fs.readdir(notesDir()).catch(() => [] as string[]);

    const readTitle = async (noteId: string) =>
      JSON.parse(await fs.readFile(path.join(notesDir(), `${noteId}.json`), 'utf8')).title;

    /** Makes the write of the given note fail; every other write goes through. */
    const failWriteOf = (noteId: string, failure: Error) => {
      const realWriteFile = fs.writeFile.bind(fs);
      return jest.spyOn(fs, 'writeFile').mockImplementation((async (
        file: unknown,
        data: unknown,
        options?: unknown
      ) => {
        if (path.basename(String(file)).startsWith(`${noteId}.json`)) {
          throw failure;
        }
        return (realWriteFile as (...args: unknown[]) => Promise<void>)(file, data, options);
      }) as unknown as typeof fs.writeFile);
    };

    afterEach(() => {
      jest.restoreAllMocks();
    });

    it('removes the new notes already written by the batch and rethrows the original error', async () => {
      const failure = new Error('disk full');
      failWriteOf('b', failure);

      await expect(storage.append('s1', [note('a'), note('b'), note('c')])).rejects.toBe(failure);
      jest.restoreAllMocks();

      expect(await listNotesDir()).toEqual([]);
      expect(await storage.loadAll('s1')).toEqual([]);
    });

    it('restores the previous content of a note the batch rewrote', async () => {
      await storage.append('s1', [titled('a', 'old title')]);
      const failure = new Error('disk full');
      failWriteOf('b', failure);

      await expect(
        storage.append('s1', [titled('a', 'new title'), note('b'), note('c')])
      ).rejects.toBe(failure);
      jest.restoreAllMocks();

      expect(await listNotesDir()).toEqual(['a.json']);
      expect(await readTitle('a')).toBe('old title');
      expect((await storage.loadAll('s1')).map((n) => n.noteId)).toEqual(['a']);
    });

    it('never touches the notes of an earlier complete batch', async () => {
      await storage.append('s1', [titled('x', 'x title'), titled('y', 'y title')]);
      const failure = new Error('disk full');
      failWriteOf('b', failure);

      await expect(storage.append('s1', [note('a'), note('b')])).rejects.toBe(failure);
      jest.restoreAllMocks();

      expect((await listNotesDir()).sort()).toEqual(['x.json', 'y.json']);
      expect(await readTitle('x')).toBe('x title');
      expect(await readTitle('y')).toBe('y title');
    });

    it('writes every note of a successful batch and leaves no other file', async () => {
      await storage.append('s1', [titled('a', 'old title')]);

      await storage.append('s1', [titled('a', 'new title'), note('b'), note('c')]);

      expect((await listNotesDir()).sort()).toEqual(['a.json', 'b.json', 'c.json']);
      expect(await readTitle('a')).toBe('new title');
      expect((await storage.loadAll('s1')).map((n) => n.noteId).sort()).toEqual(['a', 'b', 'c']);
    });

    it('leaves nothing when the first write fails', async () => {
      const failure = new Error('disk full');
      failWriteOf('a', failure);

      await expect(storage.append('s1', [note('a'), note('b')])).rejects.toBe(failure);
      jest.restoreAllMocks();

      expect(await listNotesDir()).toEqual([]);
      expect(await storage.loadAll('s1')).toEqual([]);
    });

    it('rethrows the original error when the rollback itself fails', async () => {
      const failure = new Error('disk full');
      failWriteOf('b', failure);
      const rollbackFailure = new Error('cannot delete');
      const realRm = fs.rm.bind(fs);
      const realUnlink = fs.unlink.bind(fs);
      jest.spyOn(fs, 'rm').mockImplementation((async (target: unknown, options?: unknown) => {
        if (path.basename(String(target)) === 'a.json') throw rollbackFailure;
        return (realRm as (...args: unknown[]) => Promise<void>)(target, options);
      }) as unknown as typeof fs.rm);
      jest.spyOn(fs, 'unlink').mockImplementation((async (target: unknown) => {
        if (path.basename(String(target)) === 'a.json') throw rollbackFailure;
        return realUnlink(target as string);
      }) as unknown as typeof fs.unlink);

      await expect(storage.append('s1', [note('a'), note('b'), note('c')])).rejects.toBe(failure);
    });
  });
});
