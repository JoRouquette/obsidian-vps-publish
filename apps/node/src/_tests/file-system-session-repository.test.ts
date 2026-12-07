import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  type LoggerPort,
  type Session,
  SessionNotFoundError,
  type SessionStatus,
} from '@core-domain';

import { FileSystemSessionRepository } from '../infra/filesystem/file-system-session.repository';

describe('FileSystemSessionRepository', () => {
  let tmpDir: string;
  let repository: FileSystemSessionRepository;

  const baseSession: Session = {
    id: 'session-1',
    notesPlanned: 1,
    assetsPlanned: 1,
    notesProcessed: 0,
    assetsProcessed: 0,
    status: 'active' as SessionStatus,
    createdAt: new Date('2023-01-01T00:00:00Z'),
    updatedAt: new Date('2023-01-01T00:00:00Z'),
  };

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sessions-'));
    repository = new FileSystemSessionRepository(tmpDir);
  });

  it('refuses session ids that could leave the sessions root', async () => {
    expect(await repository.findById('../escape')).toBeNull();
    await expect(repository.create({ ...baseSession, id: '../escape' })).rejects.toThrow(
      'Invalid session id'
    );
    await expect(repository.save({ ...baseSession, id: 'a/b' })).rejects.toThrow(
      'Invalid session id'
    );
  });

  it('persists the finalization state and lists the unfinished ones', async () => {
    const finished = (id: string, state: 'queued' | 'processing' | 'completed' | 'failed') => ({
      ...baseSession,
      id,
      status: 'finished' as SessionStatus,
      finalization: { jobId: `job-${id}`, state, updatedAt: '2026-12-02T10:00:00.000Z' },
    });
    await repository.create(finished('q', 'queued'));
    await repository.create(finished('p', 'processing'));
    await repository.create(finished('c', 'completed'));
    await repository.create(finished('f', 'failed'));
    await repository.create({ ...baseSession, id: 'active-one' });

    const unfinished = await repository.listFinalizing();

    expect(unfinished.map((s) => s.id).sort()).toEqual(['p', 'q']);
    expect(unfinished.find((s) => s.id === 'q')?.finalization).toEqual({
      jobId: 'job-q',
      state: 'queued',
      updatedAt: '2026-12-02T10:00:00.000Z',
    });
  });

  it('keeps the recorded result and error of a finalization across a write and a read', async () => {
    const result = {
      notesProcessed: 4,
      assetsProcessed: 2,
      promotionStats: {
        notesPublished: 3,
        notesDeduplicated: 1,
        notesDeleted: 0,
        assetsPublished: 2,
        assetsDeduplicated: 0,
      },
      contentRevision: 'rev-1',
      finalizationTimings: { promoting_content: 12 },
    };
    await repository.create({
      ...baseSession,
      id: 'done',
      status: 'finished' as SessionStatus,
      finalization: {
        jobId: 'job-done',
        state: 'completed',
        updatedAt: '2026-12-02T10:00:00.000Z',
        result,
      },
    });
    await repository.create({
      ...baseSession,
      id: 'broken',
      status: 'finished' as SessionStatus,
      finalization: {
        jobId: 'job-broken',
        state: 'failed',
        updatedAt: '2026-12-02T10:00:00.000Z',
        error: 'disk full',
      },
    });

    expect((await repository.findById('done'))?.finalization?.result).toEqual(result);
    expect((await repository.findById('broken'))?.finalization?.error).toBe('disk full');
  });

  afterEach(() => {
    jest.restoreAllMocks();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('keeps the previous version readable when the process dies while a save is written', async () => {
    await repository.create({ ...baseSession, notesProcessed: 3 });
    const write = fs.promises.writeFile.bind(fs.promises);
    // The write gets as far as the first bytes, then the process is killed.
    jest.spyOn(fs.promises, 'writeFile').mockImplementationOnce(async (target, data) => {
      await write(target, String(data).slice(0, 12));
      throw new Error('killed');
    });

    await expect(repository.save({ ...baseSession, notesProcessed: 9 })).rejects.toThrow('killed');
    jest.restoreAllMocks();

    expect((await repository.findById(baseSession.id))?.notesProcessed).toBe(3);
    expect(fs.readdirSync(tmpDir)).toEqual(['session-1.json']);
  });

  it('reports a session file it cannot read and still lists the others', async () => {
    const logger = { warn: jest.fn() } as unknown as jest.Mocked<LoggerPort>;
    const reporting = new FileSystemSessionRepository(tmpDir, logger);
    await reporting.create({
      ...baseSession,
      id: 'ok',
      status: 'finished' as SessionStatus,
      finalization: { jobId: 'job-ok', state: 'processing', updatedAt: '2026-12-02T10:00:00.000Z' },
    });
    fs.writeFileSync(path.join(tmpDir, 'torn.json'), '{"id": "torn", "status": "fini', 'utf8');

    const unfinished = await reporting.listFinalizing();

    expect(unfinished.map((s) => s.id)).toEqual(['ok']);
    expect(logger.warn).toHaveBeenCalledTimes(1);
    expect(JSON.stringify((logger.warn as jest.Mock).mock.calls[0])).toContain('torn.json');
  });

  it('lists only the finished sessions that have no finalization record', async () => {
    const finished = (id: string, state?: 'queued' | 'processing' | 'completed' | 'failed') => ({
      ...baseSession,
      id,
      status: 'finished' as SessionStatus,
      ...(state === undefined
        ? {}
        : { finalization: { jobId: `job-${id}`, state, updatedAt: '2026-12-02T10:00:00.000Z' } }),
    });
    await repository.create(finished('legacy'));
    await repository.create(finished('q', 'queued'));
    await repository.create(finished('c', 'completed'));
    await repository.create(finished('f', 'failed'));
    await repository.create({ ...baseSession, id: 'active-one' });

    const legacy = await repository.listFinishedWithoutFinalization();

    expect(legacy.map((s) => s.id)).toEqual(['legacy']);
    expect(legacy[0].finalization).toBeUndefined();
  });

  it('ignores an unreadable session file when listing the finished sessions without finalization', async () => {
    const logger = { warn: jest.fn() } as unknown as jest.Mocked<LoggerPort>;
    const reporting = new FileSystemSessionRepository(tmpDir, logger);
    await reporting.create({ ...baseSession, id: 'legacy', status: 'finished' as SessionStatus });
    fs.writeFileSync(path.join(tmpDir, 'torn.json'), '{"id": "torn", "status": "fini', 'utf8');

    const legacy = await reporting.listFinishedWithoutFinalization();

    expect(legacy.map((s) => s.id)).toEqual(['legacy']);
    expect(logger.warn).toHaveBeenCalled();
  });

  it('creates and finds a session round-trip with dates', async () => {
    await repository.create(baseSession);

    const found = await repository.findById(baseSession.id);
    expect(found).not.toBeNull();
    expect(found?.id).toBe(baseSession.id);
    expect(found?.createdAt).toBeInstanceOf(Date);
    expect(found?.updatedAt).toBeInstanceOf(Date);
  });

  describe('schemaVersion', () => {
    const readFile = (id: string) =>
      JSON.parse(fs.readFileSync(path.join(tmpDir, `${id}.json`), 'utf8')) as Record<
        string,
        unknown
      >;

    it('writes schemaVersion 1 on create and on save, and keeps it out of the session', async () => {
      await repository.create(baseSession);
      expect(readFile(baseSession.id).schemaVersion).toBe(1);

      await repository.save({ ...baseSession, notesProcessed: 1 });
      expect(readFile(baseSession.id).schemaVersion).toBe(1);

      const found = await repository.findById(baseSession.id);
      expect(found).not.toHaveProperty('schemaVersion');
    });

    it.each([
      ['absent', undefined],
      ['unknown', 99],
      ['not a number', 'v2'],
    ])('reads a session file whose schemaVersion is %s', async (_label, schemaVersion) => {
      const { createdAt, updatedAt, ...rest } = baseSession;
      fs.writeFileSync(
        path.join(tmpDir, 'old.json'),
        JSON.stringify({
          ...rest,
          id: 'old',
          createdAt: createdAt.toISOString(),
          updatedAt: updatedAt.toISOString(),
          ...(schemaVersion === undefined ? {} : { schemaVersion }),
        }),
        'utf8'
      );

      const found = await repository.findById('old');

      expect(found?.id).toBe('old');
      expect(found?.createdAt).toBeInstanceOf(Date);
      expect((await repository.listRecent()).map((s) => s.id)).toEqual(['old']);
    });
  });

  it('returns null when session file does not exist', async () => {
    const found = await repository.findById('missing');
    expect(found).toBeNull();
  });

  it('saves changes to an existing session', async () => {
    await repository.create(baseSession);
    const updated: Session = {
      ...baseSession,
      status: 'finished' as SessionStatus,
      updatedAt: new Date('2023-01-02T00:00:00Z'),
    };

    await repository.save(updated);

    const found = await repository.findById(baseSession.id);
    expect(found?.status).toBe('finished');
    expect(found?.updatedAt.getTime()).toBe(new Date('2023-01-02T00:00:00Z').getTime());
  });

  it('throws SessionNotFoundError when saving a missing session', async () => {
    await expect(repository.save(baseSession)).rejects.toBeInstanceOf(SessionNotFoundError);
  });

  it('throws when creating an existing session file', async () => {
    await repository.create(baseSession);
    await expect(repository.create(baseSession)).rejects.toBeDefined();
  });

  describe('acknowledged uploads', () => {
    it('lists nothing for a session without acknowledged upload', async () => {
      await repository.create(baseSession);
      expect(await repository.listUploads(baseSession.id)).toEqual([]);
    });

    it('records each upload once, in a file apart, leaving the session file unchanged', async () => {
      await repository.create(baseSession);
      const sessionFile = fs.readFileSync(path.join(tmpDir, 'session-1.json'), 'utf8');

      await repository.recordUpload(baseSession.id, 'notes-session-1-a');
      await repository.recordUpload(baseSession.id, 'assets-session-1-b');
      await repository.recordUpload(baseSession.id, 'notes-session-1-a');

      expect(await repository.listUploads(baseSession.id)).toEqual([
        'notes-session-1-a',
        'assets-session-1-b',
      ]);
      expect(fs.readFileSync(path.join(tmpDir, 'session-1.json'), 'utf8')).toBe(sessionFile);
      expect(fs.readdirSync(tmpDir).sort()).toEqual(['session-1.json', 'session-1.uploads.json']);
    });

    it('keeps the previous acknowledgements when the process dies while one is written', async () => {
      await repository.recordUpload(baseSession.id, 'notes-session-1-a');
      const write = fs.promises.writeFile.bind(fs.promises);
      jest.spyOn(fs.promises, 'writeFile').mockImplementationOnce(async (target, data) => {
        await write(target, String(data).slice(0, 5));
        throw new Error('killed');
      });

      await expect(repository.recordUpload(baseSession.id, 'notes-session-1-b')).rejects.toThrow(
        'killed'
      );
      jest.restoreAllMocks();

      expect(await repository.listUploads(baseSession.id)).toEqual(['notes-session-1-a']);
    });

    it('never lists the acknowledgements file as a session, nor reports it as unreadable', async () => {
      const logger = { warn: jest.fn() } as unknown as jest.Mocked<LoggerPort>;
      const reporting = new FileSystemSessionRepository(tmpDir, logger);
      await reporting.create(baseSession);
      await reporting.recordUpload(baseSession.id, 'notes-session-1-a');

      expect((await reporting.listRecent()).map((s) => s.id)).toEqual(['session-1']);
      expect(logger.warn).not.toHaveBeenCalled();
    });

    it('refuses an unsafe session id', async () => {
      await expect(repository.recordUpload('../escape', 'x')).rejects.toThrow('Invalid session id');
      await expect(repository.listUploads('../escape')).rejects.toThrow('Invalid session id');
    });
  });

  describe('delete', () => {
    it('removes only the requested session file and leaves the other sessions intact', async () => {
      await repository.create({ ...baseSession, id: 'gone' });
      await repository.create({ ...baseSession, id: 'kept' });

      await repository.delete('gone');

      expect(fs.readdirSync(tmpDir)).toEqual(['kept.json']);
      expect(await repository.findById('gone')).toBeNull();
      expect((await repository.findById('kept'))?.id).toBe('kept');
    });

    it('also removes the acknowledged uploads file of the session', async () => {
      await repository.create({ ...baseSession, id: 'gone' });
      await repository.recordUpload('gone', 'notes-gone-1');

      await repository.delete('gone');

      expect(fs.readdirSync(tmpDir)).toEqual([]);
    });

    it('does not throw when the session file is already absent', async () => {
      await expect(repository.delete('missing')).resolves.toBeUndefined();
    });

    it.each(['..', '../escape', 'a/b', 'a\\b', ''])(
      'refuses the unsafe session id %p and deletes nothing',
      async (id) => {
        const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'sessions-outside-'));
        const sessionRoot = path.join(outside, 'sessions');
        fs.mkdirSync(sessionRoot);
        const bystanders = ['escape.json', '..json', 'b.json', '.json'];
        for (const name of bystanders) {
          fs.writeFileSync(path.join(outside, name), '{}', 'utf8');
        }
        fs.mkdirSync(path.join(sessionRoot, 'a'));
        fs.writeFileSync(path.join(sessionRoot, 'a', 'b.json'), '{}', 'utf8');
        const confined = new FileSystemSessionRepository(sessionRoot);
        await confined.create({ ...baseSession, id: 'kept' });

        try {
          await expect(confined.delete(id)).rejects.toThrow('Invalid session id');

          for (const name of bystanders) {
            expect(fs.existsSync(path.join(outside, name))).toBe(true);
          }
          expect(fs.existsSync(path.join(sessionRoot, 'a', 'b.json'))).toBe(true);
          expect(fs.existsSync(path.join(sessionRoot, 'kept.json'))).toBe(true);
        } finally {
          fs.rmSync(outside, { recursive: true, force: true });
        }
      }
    );
  });
});
