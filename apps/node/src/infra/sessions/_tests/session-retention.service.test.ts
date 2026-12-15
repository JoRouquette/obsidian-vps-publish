import type { LoggerPort, Session, SessionFinalizationState, SessionStatus } from '@core-domain';

import { KeyedMutex } from '../keyed-mutex';
import { SessionRetentionService } from '../session-retention.service';

const HOUR_MS = 60 * 60 * 1000;
const MINUTE_MS = 60 * 1000;
const NOW = Date.UTC(2026, 11, 5, 12, 0, 0);
const ABANDON_AFTER_HOURS = 48;
const INTERVAL_MINUTES = 30;

const makeSession = (
  id: string,
  status: SessionStatus,
  ageMs: number,
  extra: Partial<Session> = {}
): Session => ({
  id,
  status,
  notesPlanned: 1,
  assetsPlanned: 0,
  notesProcessed: 0,
  assetsProcessed: 0,
  createdAt: new Date(NOW - ageMs),
  updatedAt: new Date(NOW - ageMs),
  ...extra,
});

const clone = (session: Session): Session => ({
  ...session,
  createdAt: new Date(session.createdAt.getTime()),
  updatedAt: new Date(session.updatedAt.getTime()),
});

/** In-memory repository; `listRecent` and `findById` read the same store unless overridden. */
const makeRepository = (sessions: Session[]) => {
  const store = new Map<string, Session>(sessions.map((s) => [s.id, clone(s)]));
  return {
    store,
    create: jest.fn(async (session: Session) => {
      store.set(session.id, clone(session));
    }),
    findById: jest.fn(async (id: string) => {
      const session = store.get(id);
      return session ? clone(session) : null;
    }),
    save: jest.fn(async (session: Session) => {
      store.set(session.id, clone(session));
    }),
    listRecent: jest.fn(async (_limit: number) => [...store.values()].map(clone)),
    delete: jest.fn(async (id: string) => {
      store.delete(id);
    }),
  };
};

const makeLogger = () => {
  const logger = {
    debug: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    child: jest.fn(),
  };
  logger.child.mockReturnValue(logger);
  return logger;
};

type Repository = ReturnType<typeof makeRepository>;

const setup = (
  sessions: Session[],
  overrides: {
    abandonAfterHours?: number;
    retentionDays?: number;
    repository?: Repository;
    locks?: KeyedMutex;
  } = {}
) => {
  const events: string[] = [];
  const repository = overrides.repository ?? makeRepository(sessions);
  const deleteFromStore = repository.delete.getMockImplementation();
  repository.delete.mockImplementation(async (id: string) => {
    events.push(`delete:${id}`);
    await deleteFromStore?.(id);
  });
  const locks = overrides.locks ?? new KeyedMutex();
  const logger = makeLogger();
  const stagingManager = {
    discardSession: jest.fn(async (sessionId: string) => {
      events.push(`discard:${sessionId}`);
    }),
  };
  const abortSessionHandler = {
    handle: jest.fn(async ({ sessionId }: { sessionId: string }) => {
      events.push(`abort:${sessionId}`);
      const session = repository.store.get(sessionId);
      if (session) {
        // Like the real handler, aborting records fresh activity on the session.
        repository.store.set(sessionId, {
          ...session,
          status: 'aborted',
          updatedAt: new Date(NOW),
        });
      }
      return { sessionId, success: true };
    }),
  };

  const service = new SessionRetentionService({
    sessionRepository: repository,
    abortSessionHandler,
    stagingManager,
    locks,
    logger: logger as unknown as LoggerPort,
    abandonAfterHours: overrides.abandonAfterHours ?? ABANDON_AFTER_HOURS,
    ...(overrides.retentionDays === undefined ? {} : { retentionDays: overrides.retentionDays }),
    intervalMinutes: INTERVAL_MINUTES,
    now: () => NOW,
  });

  return { service, repository, locks, logger, stagingManager, abortSessionHandler, events };
};

const OLD = (ABANDON_AFTER_HOURS + 2) * HOUR_MS;
const VERY_OLD = 365 * 24 * HOUR_MS;

describe('SessionRetentionService', () => {
  describe('sweep', () => {
    it('discards then aborts every pending or active session older than the threshold', async () => {
      const { service, stagingManager, abortSessionHandler, events } = setup([
        makeSession('pending-old', 'pending', OLD),
        makeSession('active-old', 'active', OLD),
      ]);

      const result = await service.sweep();

      expect([...result.aborted].sort()).toEqual(['active-old', 'pending-old']);
      expect(stagingManager.discardSession).toHaveBeenCalledWith('pending-old');
      expect(stagingManager.discardSession).toHaveBeenCalledWith('active-old');
      expect(abortSessionHandler.handle).toHaveBeenCalledWith({ sessionId: 'pending-old' });
      expect(abortSessionHandler.handle).toHaveBeenCalledWith({ sessionId: 'active-old' });
      for (const id of ['pending-old', 'active-old']) {
        expect(events.indexOf(`discard:${id}`)).toBeGreaterThanOrEqual(0);
        expect(events.indexOf(`discard:${id}`)).toBeLessThan(events.indexOf(`abort:${id}`));
      }
    });

    it('reads every stored session, not only the most recent ones', async () => {
      const { service, repository } = setup([makeSession('pending-old', 'pending', OLD)]);

      await service.sweep();

      expect(repository.listRecent).toHaveBeenCalledWith(Number.MAX_SAFE_INTEGER);
    });

    it('leaves a session just under the threshold and treats one just over it', async () => {
      const threshold = ABANDON_AFTER_HOURS * HOUR_MS;
      const { service, stagingManager, abortSessionHandler } = setup([
        makeSession('just-under', 'active', threshold - MINUTE_MS),
        makeSession('just-over', 'active', threshold + MINUTE_MS),
      ]);

      const result = await service.sweep();

      expect(result.aborted).toEqual(['just-over']);
      expect(stagingManager.discardSession).not.toHaveBeenCalledWith('just-under');
      expect(abortSessionHandler.handle).not.toHaveBeenCalledWith({ sessionId: 'just-under' });
    });

    it.each<SessionFinalizationState>(['queued', 'processing', 'completed', 'failed'])(
      'never touches a finished session whose finalization is %s, however old',
      async (state) => {
        const { service, stagingManager, abortSessionHandler } = setup([
          makeSession('finished-old', 'finished', VERY_OLD, {
            finalization: {
              jobId: 'job-1',
              state,
              updatedAt: new Date(NOW - VERY_OLD).toISOString(),
            },
          }),
        ]);

        const result = await service.sweep();

        expect(result.aborted).toEqual([]);
        expect(stagingManager.discardSession).not.toHaveBeenCalled();
        expect(abortSessionHandler.handle).not.toHaveBeenCalled();
      }
    );

    it('never touches a finished session without finalization record, however old', async () => {
      const { service, stagingManager, abortSessionHandler } = setup([
        makeSession('finished-legacy', 'finished', VERY_OLD),
      ]);

      const result = await service.sweep();

      expect(result.aborted).toEqual([]);
      expect(stagingManager.discardSession).not.toHaveBeenCalled();
      expect(abortSessionHandler.handle).not.toHaveBeenCalled();
    });

    it('never touches an already aborted session, however old', async () => {
      const { service, stagingManager, abortSessionHandler } = setup([
        makeSession('aborted-old', 'aborted', VERY_OLD),
      ]);

      const result = await service.sweep();

      expect(result.aborted).toEqual([]);
      expect(stagingManager.discardSession).not.toHaveBeenCalled();
      expect(abortSessionHandler.handle).not.toHaveBeenCalled();
    });

    it('skips a session whose lock is held, then treats it on a later sweep once released', async () => {
      const { service, locks, stagingManager, abortSessionHandler } = setup([
        makeSession('busy-old', 'active', OLD),
      ]);
      let release!: () => void;
      const held = locks.run('busy-old', () => new Promise<void>((resolve) => (release = resolve)));

      const first = await service.sweep();

      expect(first.aborted).toEqual([]);
      expect(stagingManager.discardSession).not.toHaveBeenCalled();
      expect(abortSessionHandler.handle).not.toHaveBeenCalled();

      release();
      await held;

      const second = await service.sweep();

      expect(second.aborted).toEqual(['busy-old']);
      expect(stagingManager.discardSession).toHaveBeenCalledWith('busy-old');
      expect(abortSessionHandler.handle).toHaveBeenCalledWith({ sessionId: 'busy-old' });
    });

    it.each<[string, Session]>([
      [
        'finished',
        makeSession('raced', 'finished', OLD, {
          finalization: {
            jobId: 'job-1',
            state: 'queued',
            updatedAt: new Date(NOW).toISOString(),
          },
        }),
      ],
      ['refreshed', makeSession('raced', 'active', MINUTE_MS)],
    ])(
      'reads the session again under the lock and leaves it when it was %s in between',
      async (_label, current) => {
        const repository = makeRepository([current]);
        repository.listRecent.mockResolvedValue([makeSession('raced', 'active', OLD)]);
        const { service, stagingManager, abortSessionHandler } = setup([], { repository });

        const result = await service.sweep();

        expect(repository.findById).toHaveBeenCalledWith('raced');
        expect(result.aborted).toEqual([]);
        expect(stagingManager.discardSession).not.toHaveBeenCalled();
        expect(abortSessionHandler.handle).not.toHaveBeenCalled();
      }
    );

    it('does nothing when the purge is disabled with 0 hours', async () => {
      const { service, repository, stagingManager, abortSessionHandler } = setup(
        [makeSession('pending-old', 'pending', VERY_OLD)],
        { abandonAfterHours: 0 }
      );

      const result = await service.sweep();

      expect(result.aborted).toEqual([]);
      expect(repository.listRecent).not.toHaveBeenCalled();
      expect(stagingManager.discardSession).not.toHaveBeenCalled();
      expect(abortSessionHandler.handle).not.toHaveBeenCalled();
    });

    it('keeps going after a failure on one session, logs it and does not reject', async () => {
      const { service, stagingManager, abortSessionHandler, logger } = setup([
        makeSession('first', 'active', OLD),
        makeSession('second', 'active', OLD),
      ]);
      stagingManager.discardSession.mockImplementation(async (sessionId: string) => {
        if (sessionId === 'first') throw new Error('disk full');
      });

      const result = await service.sweep();

      expect(result.aborted).toEqual(['second']);
      expect(abortSessionHandler.handle).toHaveBeenCalledWith({ sessionId: 'second' });
      expect(logger.error).toHaveBeenCalled();
    });

    it('does not mark a session aborted when its staging cleanup fails, so a later sweep retries it', async () => {
      const { service, stagingManager, abortSessionHandler, repository } = setup([
        makeSession('stuck', 'active', OLD),
      ]);
      stagingManager.discardSession.mockRejectedValueOnce(new Error('disk full'));

      const first = await service.sweep();

      expect(first.aborted).toEqual([]);
      expect(abortSessionHandler.handle).not.toHaveBeenCalled();
      expect(repository.store.get('stuck')?.status).toBe('active');

      const second = await service.sweep();

      expect(second.aborted).toEqual(['stuck']);
      expect(abortSessionHandler.handle).toHaveBeenCalledWith({ sessionId: 'stuck' });
    });

    it('does not reject and logs an error when the sessions cannot be listed', async () => {
      const { service, repository, logger } = setup([]);
      repository.listRecent.mockRejectedValueOnce(new Error('unreadable'));

      await expect(service.sweep()).resolves.toEqual({ aborted: [], deleted: [] });
      expect(logger.error).toHaveBeenCalled();
    });

    it('logs each treated session with its id and its age in hours', async () => {
      const { service, logger } = setup([makeSession('pending-old', 'pending', 50 * HOUR_MS)]);

      await service.sweep();

      const calls = logger.info.mock.calls.map((call) => JSON.stringify(call));
      const sessionCall = calls.find((call) => call.includes('pending-old'));
      expect(sessionCall).toBeDefined();
      expect(sessionCall).toMatch(/[^\d.]50(\.0+)?[^\d.]/);
    });
  });

  describe('deletion of closed sessions', () => {
    const DAY_MS = 24 * HOUR_MS;
    const RETENTION_DAYS = 30;
    const CLOSED_OLD = (RETENTION_DAYS + 10) * DAY_MS;

    const finishedWith = (id: string, state: SessionFinalizationState, ageMs: number): Session =>
      makeSession(id, 'finished', ageMs, {
        finalization: { jobId: `job-${id}`, state, updatedAt: new Date(NOW - ageMs).toISOString() },
      });

    it('discards the residual folders then deletes the file of an aborted session older than the retention', async () => {
      const { service, repository, stagingManager, abortSessionHandler, events } = setup(
        [makeSession('aborted-old', 'aborted', CLOSED_OLD)],
        { retentionDays: RETENTION_DAYS }
      );

      const result = await service.sweep();

      expect(result).toEqual({ aborted: [], deleted: ['aborted-old'] });
      expect(stagingManager.discardSession).toHaveBeenCalledWith('aborted-old');
      expect(repository.delete).toHaveBeenCalledWith('aborted-old');
      expect(events.indexOf('discard:aborted-old')).toBeGreaterThanOrEqual(0);
      expect(events.indexOf('discard:aborted-old')).toBeLessThan(
        events.indexOf('delete:aborted-old')
      );
      expect(repository.store.has('aborted-old')).toBe(false);
      expect(abortSessionHandler.handle).not.toHaveBeenCalled();
    });

    it.each<SessionFinalizationState>(['completed', 'failed'])(
      'deletes a finished session whose finalization is %s once older than the retention',
      async (state) => {
        const { service, repository, stagingManager, events } = setup(
          [finishedWith('finished-old', state, CLOSED_OLD)],
          { retentionDays: RETENTION_DAYS }
        );

        const result = await service.sweep();

        expect(result.deleted).toEqual(['finished-old']);
        expect(stagingManager.discardSession).toHaveBeenCalledWith('finished-old');
        expect(events.indexOf('discard:finished-old')).toBeLessThan(
          events.indexOf('delete:finished-old')
        );
        expect(repository.store.has('finished-old')).toBe(false);
      }
    );

    it.each<[string, Session]>([
      ['pending', makeSession('kept', 'pending', VERY_OLD)],
      ['active', makeSession('kept', 'active', VERY_OLD)],
      ['finished and queued', finishedWith('kept', 'queued', VERY_OLD)],
      ['finished and processing', finishedWith('kept', 'processing', VERY_OLD)],
      ['finished without finalization record', makeSession('kept', 'finished', VERY_OLD)],
    ])('never deletes a %s session, however old', async (_label, session) => {
      const { service, repository, stagingManager } = setup([session], {
        abandonAfterHours: 0,
        retentionDays: RETENTION_DAYS,
      });

      const result = await service.sweep();

      expect(result).toEqual({ aborted: [], deleted: [] });
      expect(repository.delete).not.toHaveBeenCalled();
      expect(stagingManager.discardSession).not.toHaveBeenCalled();
      expect(repository.store.has('kept')).toBe(true);
    });

    it('keeps a closed session just under the retention and deletes one just over it', async () => {
      const threshold = RETENTION_DAYS * DAY_MS;
      const { service, repository, stagingManager } = setup(
        [
          makeSession('just-under', 'aborted', threshold - MINUTE_MS),
          makeSession('just-over', 'aborted', threshold + MINUTE_MS),
        ],
        { retentionDays: RETENTION_DAYS }
      );

      const result = await service.sweep();

      expect(result.deleted).toEqual(['just-over']);
      expect(repository.delete).not.toHaveBeenCalledWith('just-under');
      expect(stagingManager.discardSession).not.toHaveBeenCalledWith('just-under');
      expect(repository.store.has('just-under')).toBe(true);
    });

    it('skips a closed session whose lock is held, then deletes it on a later sweep once released', async () => {
      const { service, locks, repository, stagingManager } = setup(
        [makeSession('busy-old', 'aborted', CLOSED_OLD)],
        { retentionDays: RETENTION_DAYS }
      );
      let release!: () => void;
      const held = locks.run('busy-old', () => new Promise<void>((resolve) => (release = resolve)));

      const first = await service.sweep();

      expect(first.deleted).toEqual([]);
      expect(stagingManager.discardSession).not.toHaveBeenCalled();
      expect(repository.delete).not.toHaveBeenCalled();

      release();
      await held;

      const second = await service.sweep();

      expect(second.deleted).toEqual(['busy-old']);
      expect(repository.delete).toHaveBeenCalledWith('busy-old');
    });

    it.each<[string, Session[]]>([
      ['already gone', []],
      ['refreshed', [makeSession('raced', 'aborted', MINUTE_MS)]],
      ['finished again and queued', [finishedWith('raced', 'queued', CLOSED_OLD)]],
    ])(
      'reads the session again under the lock and leaves it when it was %s in between',
      async (_label, current) => {
        const repository = makeRepository(current);
        repository.listRecent.mockResolvedValue([makeSession('raced', 'aborted', CLOSED_OLD)]);
        const { service, stagingManager } = setup([], {
          repository,
          retentionDays: RETENTION_DAYS,
        });

        const result = await service.sweep();

        expect(repository.findById).toHaveBeenCalledWith('raced');
        expect(result.deleted).toEqual([]);
        expect(stagingManager.discardSession).not.toHaveBeenCalled();
        expect(repository.delete).not.toHaveBeenCalled();
      }
    );

    it('keeps the session file when the residual folders cannot be discarded, so a later sweep retries it', async () => {
      const { service, repository, stagingManager, logger } = setup(
        [makeSession('stuck', 'aborted', CLOSED_OLD)],
        { retentionDays: RETENTION_DAYS }
      );
      stagingManager.discardSession.mockRejectedValueOnce(new Error('disk full'));

      const first = await service.sweep();

      expect(first.deleted).toEqual([]);
      expect(repository.delete).not.toHaveBeenCalled();
      expect(repository.store.has('stuck')).toBe(true);
      expect(logger.error).toHaveBeenCalled();

      const second = await service.sweep();

      expect(second.deleted).toEqual(['stuck']);
      expect(repository.store.has('stuck')).toBe(false);
    });

    it('keeps going after a deletion failure on one session, logs it and does not reject', async () => {
      const { service, repository, logger } = setup(
        [makeSession('first', 'aborted', CLOSED_OLD), makeSession('second', 'aborted', CLOSED_OLD)],
        { retentionDays: RETENTION_DAYS }
      );
      repository.delete.mockImplementation(async (id: string) => {
        if (id === 'first') throw new Error('EPERM');
        repository.store.delete(id);
      });

      const result = await service.sweep();

      expect(result.deleted).toEqual(['second']);
      expect(repository.store.has('first')).toBe(true);
      expect(logger.error).toHaveBeenCalled();
    });

    it('does not reject and logs an error when the sessions cannot be listed', async () => {
      const { service, repository, logger } = setup([], {
        abandonAfterHours: 0,
        retentionDays: RETENTION_DAYS,
      });
      repository.listRecent.mockRejectedValueOnce(new Error('unreadable'));

      await expect(service.sweep()).resolves.toEqual({ aborted: [], deleted: [] });
      expect(logger.error).toHaveBeenCalled();
    });

    it('logs each deleted session with its id and its age in days', async () => {
      const { service, logger } = setup([makeSession('aborted-old', 'aborted', 40 * DAY_MS)], {
        retentionDays: RETENTION_DAYS,
      });

      await service.sweep();

      const calls = logger.info.mock.calls.map((call) => JSON.stringify(call));
      const sessionCall = calls.find((call) => call.includes('aborted-old'));
      expect(sessionCall).toBeDefined();
      expect(sessionCall).toMatch(/[^\d.]40(\.0+)?[^\d.]/);
    });

    it('does not delete in the same sweep a session that this sweep has just aborted', async () => {
      const { service, repository, abortSessionHandler } = setup(
        [makeSession('stale', 'active', CLOSED_OLD)],
        { retentionDays: 1 }
      );
      // The listed sessions are the stored objects, and the abort marks them aborted in place
      // without fresh activity: the session looks expired to the deletion pass of this sweep,
      // so only the guard on the sessions it has just aborted keeps it.
      repository.listRecent.mockImplementation(async () => [...repository.store.values()]);
      abortSessionHandler.handle.mockImplementation(async ({ sessionId }) => {
        const session = repository.store.get(sessionId);
        if (session) session.status = 'aborted';
        return { sessionId, success: true };
      });

      const result = await service.sweep();

      expect(result).toEqual({ aborted: ['stale'], deleted: [] });
      expect(repository.delete).not.toHaveBeenCalled();
      expect(repository.store.get('stale')?.status).toBe('aborted');

      const second = await service.sweep();

      expect(second).toEqual({ aborted: [], deleted: ['stale'] });
      expect(repository.store.has('stale')).toBe(false);
    });

    describe('age of a finished session', () => {
      const finishedAt = (
        id: string,
        state: SessionFinalizationState,
        sessionAgeMs: number,
        finalizationUpdatedAt: string | undefined
      ): Session =>
        makeSession(id, 'finished', sessionAgeMs, {
          finalization: { jobId: `job-${id}`, state, updatedAt: finalizationUpdatedAt as string },
        });

      it.each<SessionFinalizationState>(['completed', 'failed'])(
        'keeps a %s session whose finalization changed today, even with an old session date',
        async (state) => {
          const { service, repository, stagingManager } = setup(
            [finishedAt('recent', state, CLOSED_OLD, new Date(NOW).toISOString())],
            { retentionDays: RETENTION_DAYS }
          );

          const result = await service.sweep();

          expect(result.deleted).toEqual([]);
          expect(repository.delete).not.toHaveBeenCalled();
          expect(stagingManager.discardSession).not.toHaveBeenCalled();
          expect(repository.store.has('recent')).toBe(true);
        }
      );

      it.each<SessionFinalizationState>(['completed', 'failed'])(
        'keeps a %s session with a recent session date and an old finalization date',
        async (state) => {
          const { service, repository } = setup(
            [finishedAt('recent', state, DAY_MS, new Date(NOW - CLOSED_OLD).toISOString())],
            { retentionDays: RETENTION_DAYS }
          );

          const result = await service.sweep();

          expect(result.deleted).toEqual([]);
          expect(repository.store.has('recent')).toBe(true);
        }
      );

      it.each<SessionFinalizationState>(['completed', 'failed'])(
        'deletes a %s session when both its dates are older than the retention',
        async (state) => {
          const { service, repository } = setup(
            [
              finishedAt(
                'old',
                state,
                CLOSED_OLD,
                new Date(NOW - (RETENTION_DAYS + 5) * DAY_MS).toISOString()
              ),
            ],
            { retentionDays: RETENTION_DAYS }
          );

          const result = await service.sweep();

          expect(result.deleted).toEqual(['old']);
          expect(repository.store.has('old')).toBe(false);
        }
      );

      it.each<[string, string | undefined]>([
        ['invalid', 'not-a-date'],
        ['missing', undefined],
      ])(
        'falls back on the session date when the finalization date is %s',
        async (_label, finalizationUpdatedAt) => {
          const { service, repository } = setup(
            [
              finishedAt('old', 'completed', CLOSED_OLD, finalizationUpdatedAt),
              finishedAt('recent', 'completed', DAY_MS, finalizationUpdatedAt),
            ],
            { retentionDays: RETENTION_DAYS }
          );

          const result = await service.sweep();

          expect(result.deleted).toEqual(['old']);
          expect(repository.store.has('recent')).toBe(true);
        }
      );

      it('counts the age of an aborted session from its session date only', async () => {
        const { service, repository } = setup(
          [
            makeSession('aborted-old', 'aborted', CLOSED_OLD, {
              finalization: {
                jobId: 'job-aborted-old',
                state: 'failed',
                updatedAt: new Date(NOW).toISOString(),
              },
            }),
          ],
          { retentionDays: RETENTION_DAYS }
        );

        const result = await service.sweep();

        expect(result.deleted).toEqual(['aborted-old']);
        expect(repository.store.has('aborted-old')).toBe(false);
      });
    });

    it('runs only the deletion when the abandon purge is disabled with 0 hours', async () => {
      const { service, stagingManager, abortSessionHandler } = setup(
        [
          makeSession('pending-old', 'pending', VERY_OLD),
          makeSession('aborted-old', 'aborted', CLOSED_OLD),
        ],
        { abandonAfterHours: 0, retentionDays: RETENTION_DAYS }
      );

      const result = await service.sweep();

      expect(result).toEqual({ aborted: [], deleted: ['aborted-old'] });
      expect(abortSessionHandler.handle).not.toHaveBeenCalled();
      expect(stagingManager.discardSession).toHaveBeenCalledTimes(1);
      expect(stagingManager.discardSession).toHaveBeenCalledWith('aborted-old');
    });

    it('deletes nothing when the retention is disabled with 0 days', async () => {
      const { service, repository } = setup([makeSession('aborted-old', 'aborted', VERY_OLD)], {
        retentionDays: 0,
      });

      const result = await service.sweep();

      expect(result.deleted).toEqual([]);
      expect(repository.delete).not.toHaveBeenCalled();
    });

    it('reads nothing when both the abandon purge and the retention are disabled', async () => {
      const { service, repository } = setup([makeSession('aborted-old', 'aborted', VERY_OLD)], {
        abandonAfterHours: 0,
        retentionDays: 0,
      });

      const result = await service.sweep();

      expect(result).toEqual({ aborted: [], deleted: [] });
      expect(repository.listRecent).not.toHaveBeenCalled();
      expect(repository.delete).not.toHaveBeenCalled();
    });
  });

  describe('start and stop', () => {
    beforeEach(() => {
      jest.useFakeTimers({ now: NOW });
    });

    afterEach(() => {
      jest.clearAllTimers();
      jest.useRealTimers();
      jest.restoreAllMocks();
    });

    it('sweeps once at start, then once per interval, until stopped', async () => {
      const { service, repository } = setup([]);

      service.start();
      await jest.advanceTimersByTimeAsync(0);
      expect(repository.listRecent).toHaveBeenCalledTimes(1);

      await jest.advanceTimersByTimeAsync(INTERVAL_MINUTES * MINUTE_MS);
      expect(repository.listRecent).toHaveBeenCalledTimes(2);

      await jest.advanceTimersByTimeAsync(INTERVAL_MINUTES * MINUTE_MS);
      expect(repository.listRecent).toHaveBeenCalledTimes(3);

      service.stop();
      await jest.advanceTimersByTimeAsync(INTERVAL_MINUTES * MINUTE_MS * 3);
      expect(repository.listRecent).toHaveBeenCalledTimes(3);
      expect(jest.getTimerCount()).toBe(0);
    });

    it('does not keep the process alive with its interval timer', async () => {
      const fakeSetInterval = global.setInterval;
      const unref = jest.fn();
      const spy = jest.spyOn(global, 'setInterval').mockImplementation(((
        handler: () => void,
        ms?: number
      ) => {
        const timer = fakeSetInterval(handler, ms);
        const originalUnref = timer.unref?.bind(timer);
        unref.mockImplementation(() => {
          originalUnref?.();
          return timer;
        });
        timer.unref = unref;
        return timer;
      }) as unknown as typeof setInterval);
      const { service } = setup([]);

      service.start();
      await jest.advanceTimersByTimeAsync(0);

      expect(spy).toHaveBeenCalledWith(expect.any(Function), INTERVAL_MINUTES * MINUTE_MS);
      expect(unref).toHaveBeenCalled();

      service.stop();
    });

    it('creates no timer and reads nothing when the purge is disabled', async () => {
      const { service, repository } = setup([makeSession('pending-old', 'pending', VERY_OLD)], {
        abandonAfterHours: 0,
      });

      service.start();
      await jest.advanceTimersByTimeAsync(0);

      expect(jest.getTimerCount()).toBe(0);
      expect(repository.listRecent).not.toHaveBeenCalled();

      service.stop();
    });

    it('starts the timer when only the retention is enabled', async () => {
      const { service, repository } = setup([], { abandonAfterHours: 0, retentionDays: 30 });

      service.start();
      await jest.advanceTimersByTimeAsync(0);
      expect(repository.listRecent).toHaveBeenCalledTimes(1);
      expect(jest.getTimerCount()).toBe(1);

      await jest.advanceTimersByTimeAsync(INTERVAL_MINUTES * MINUTE_MS);
      expect(repository.listRecent).toHaveBeenCalledTimes(2);

      service.stop();
      expect(jest.getTimerCount()).toBe(0);
    });

    it('creates no timer and reads nothing when both the purge and the retention are disabled', async () => {
      const { service, repository } = setup([makeSession('aborted-old', 'aborted', VERY_OLD)], {
        abandonAfterHours: 0,
        retentionDays: 0,
      });

      service.start();
      await jest.advanceTimersByTimeAsync(0);

      expect(jest.getTimerCount()).toBe(0);
      expect(repository.listRecent).not.toHaveBeenCalled();

      service.stop();
    });
  });
});
