import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  type LoggerPort,
  type Manifest,
  type ManifestPage,
  type Session,
  Slug,
  StaleBaseRevisionError,
} from '@core-domain';

import { ManifestFileSystem } from '../../filesystem/manifest-file-system';
import type { StagingManager } from '../../filesystem/staging-manager';
import { SessionFinalizationJobService } from '../session-finalization-job.service';
import type { SessionFinalizerService } from '../session-finalizer.service';

describe('SessionFinalizationJobService - durable state', () => {
  const baseSession = (id: string, extra: Partial<Session> = {}): Session => ({
    id,
    notesPlanned: 1,
    assetsPlanned: 0,
    notesProcessed: 1,
    assetsProcessed: 0,
    status: 'finished',
    createdAt: new Date('2026-12-01T10:00:00Z'),
    updatedAt: new Date('2026-12-01T10:00:00Z'),
    ...extra,
  });

  let stored: Map<string, Session>;
  let repository: {
    findById: jest.Mock;
    save: jest.Mock;
    create: jest.Mock;
    listFinalizing: jest.Mock;
    listFinishedWithoutFinalization: jest.Mock;
  };
  let finalizer: jest.Mocked<SessionFinalizerService>;
  let staging: jest.Mocked<StagingManager>;
  let logger: jest.Mocked<LoggerPort>;

  afterEach(() => {
    jest.restoreAllMocks();
  });

  /** Retries an assertion until it holds, instead of sleeping for a fixed delay. */
  const eventually = async (assertion: () => void, timeoutMs = 2000) => {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      try {
        assertion();
        return;
      } catch (error) {
        if (Date.now() > deadline) throw error;
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
    }
  };

  const stateOf = (sessionId: string) => stored.get(sessionId)?.finalization?.state;

  const buildService = () =>
    new SessionFinalizationJobService(finalizer, staging, repository as any, logger, 2);

  beforeEach(() => {
    stored = new Map([['s1', baseSession('s1')]]);
    repository = {
      findById: jest.fn(async (id: string) => stored.get(id) ?? null),
      save: jest.fn(async (session: Session) => {
        stored.set(session.id, structuredClone(session));
      }),
      create: jest.fn(),
      listFinalizing: jest.fn(async () => []),
      listFinishedWithoutFinalization: jest.fn(async () => []),
    };
    finalizer = {
      rebuildFromStored: jest.fn().mockResolvedValue(undefined),
      clearStoredNotes: jest.fn().mockResolvedValue(undefined),
    } as unknown as jest.Mocked<SessionFinalizerService>;
    staging = {
      promoteSession: jest.fn().mockResolvedValue(undefined),
      releaseStaging: jest.fn().mockResolvedValue(undefined),
      readPromotionIntent: jest.fn().mockResolvedValue(null),
      contentRootPath: '/tmp/test-content-durability',
      get publishedContentRoot() {
        return (this as unknown as { contentRootPath: string }).contentRootPath;
      },
      contentStagingPath: jest.fn().mockReturnValue('/tmp/test-content-durability/.staging/s1'),
    } as unknown as jest.Mocked<StagingManager>;
    logger = {
      child: jest.fn().mockReturnThis(),
      debug: jest.fn(),
      info: jest.fn(),
      warn: jest.fn(),
      error: jest.fn(),
    } as unknown as jest.Mocked<LoggerPort>;
  });

  it('records the job in the session when it is queued', async () => {
    finalizer.rebuildFromStored.mockImplementation(() => new Promise(() => {}));
    const service = buildService();

    const jobId = await service.queueFinalization('s1');

    const firstRecord = repository.save.mock.calls[0][0] as Session;
    expect(firstRecord.finalization).toMatchObject({ jobId, state: 'queued' });
  });

  it('records completed once the job succeeds', async () => {
    jest
      .spyOn(SessionFinalizationJobService.prototype as any, 'validatePostPromotion')
      .mockResolvedValue(undefined);
    jest
      .spyOn(SessionFinalizationJobService.prototype as any, 'rebuildProductionHtmlIndexes')
      .mockResolvedValue(undefined);
    jest
      .spyOn(SessionFinalizationJobService.prototype as any, 'rebuildProductionSearchIndex')
      .mockResolvedValue(undefined);
    jest
      .spyOn(SessionFinalizationJobService.prototype as any, 'loadStagingRoutes')
      .mockResolvedValue([]);
    jest
      .spyOn(SessionFinalizationJobService.prototype as any, 'appendHistory')
      .mockResolvedValue(undefined);
    const service = buildService();

    const jobId = await service.queueFinalization('s1');
    await service.waitForJob(jobId, 5000);

    expect(stored.get('s1')?.finalization).toMatchObject({ jobId, state: 'completed' });
  });

  it('records failed when the job fails', async () => {
    jest
      .spyOn(SessionFinalizationJobService.prototype as any, 'appendHistory')
      .mockResolvedValue(undefined);
    finalizer.rebuildFromStored.mockRejectedValue(new Error('boom'));
    const service = buildService();

    const jobId = await service.queueFinalization('s1');
    await expect(service.waitForJob(jobId, 5000)).rejects.toThrow('boom');

    expect(stateOf('s1')).toBe('failed');
  });

  it('does not fail the job when the session cannot be saved', async () => {
    repository.save.mockRejectedValue(new Error('disk'));
    finalizer.rebuildFromStored.mockImplementation(() => new Promise(() => {}));
    const service = buildService();

    await expect(service.queueFinalization('s1')).resolves.toEqual(expect.any(String));
    expect(logger.warn).toHaveBeenCalled();
  });

  describe('resumeInterruptedFinalizations', () => {
    it('re-queues interrupted sessions with their original job id', async () => {
      repository.listFinalizing.mockResolvedValue([
        baseSession('s-queued', {
          finalization: { jobId: 'job-q', state: 'queued', updatedAt: '2026-12-01T10:00:00.000Z' },
        }),
        baseSession('s-running', {
          finalization: {
            jobId: 'job-r',
            state: 'processing',
            updatedAt: '2026-12-01T10:00:00.000Z',
          },
        }),
      ]);
      finalizer.rebuildFromStored.mockImplementation(() => new Promise(() => {}));
      const service = buildService();

      const resumed = await service.resumeInterruptedFinalizations();

      expect(resumed).toBe(2);
      expect(service.getJobStatus('job-q')?.sessionId).toBe('s-queued');
      expect(service.getJobStatus('job-r')?.sessionId).toBe('s-running');

      await eventually(() => {
        expect(finalizer.rebuildFromStored).toHaveBeenCalledWith(
          's-queued',
          expect.any(Function),
          expect.any(Function)
        );
        expect(finalizer.rebuildFromStored).toHaveBeenCalledWith(
          's-running',
          expect.any(Function),
          expect.any(Function)
        );
      });
    });

    it('counts the runs that were not settled and carries the count across a resume', async () => {
      stored.set(
        's1',
        baseSession('s1', {
          finalization: {
            jobId: 'job-1',
            state: 'processing',
            updatedAt: '2026-12-01T10:00:00.000Z',
            attempts: 1,
          },
        })
      );
      repository.listFinalizing.mockResolvedValue([stored.get('s1')!]);
      finalizer.rebuildFromStored.mockImplementation(() => new Promise(() => {}));

      await buildService().resumeInterruptedFinalizations();

      await eventually(() => {
        expect(stored.get('s1')?.finalization).toMatchObject({ state: 'processing', attempts: 2 });
      });
    });

    it('stops resuming a finalization that keeps being interrupted', async () => {
      stored.set(
        's1',
        baseSession('s1', {
          finalization: {
            jobId: 'job-1',
            state: 'processing',
            updatedAt: '2026-12-01T10:00:00.000Z',
            attempts: 3,
          },
        })
      );
      repository.listFinalizing.mockResolvedValue([stored.get('s1')!]);
      const service = buildService();

      const resumed = await service.resumeInterruptedFinalizations();

      expect(resumed).toBe(0);
      expect(finalizer.rebuildFromStored).not.toHaveBeenCalled();
      expect(stateOf('s1')).toBe('failed');
      expect(logger.error).toHaveBeenCalledWith(
        expect.stringContaining('abandoned'),
        expect.objectContaining({ sessionId: 's1', attempts: 3 })
      );
    });

    it('starts the count again when a finish is replayed after a failure', async () => {
      stored.set(
        's1',
        baseSession('s1', {
          finalization: {
            jobId: 'job-1',
            state: 'failed',
            updatedAt: '2026-12-01T10:00:00.000Z',
            attempts: 3,
          },
        })
      );
      finalizer.rebuildFromStored.mockImplementation(() => new Promise(() => {}));

      await buildService().queueFinalization('s1');

      await eventually(() => {
        expect(stored.get('s1')?.finalization).toMatchObject({ state: 'processing', attempts: 1 });
      });
    });

    it('does nothing when the repository cannot list finalizations', async () => {
      delete (repository as any).listFinalizing;

      expect(await buildService().resumeInterruptedFinalizations()).toBe(0);
    });

    it('never throws when listing fails', async () => {
      repository.listFinalizing.mockRejectedValue(new Error('io'));

      expect(await buildService().resumeInterruptedFinalizations()).toBe(0);
      expect(logger.error).toHaveBeenCalled();
    });

    describe('finished sessions without a finalization record', () => {
      // A session finished by an older version has no finalization record: it is not replayed
      // (no second promotion), it is recorded as failed so that the plugin publishes again.
      beforeEach(() => {
        stored.set('s-legacy', baseSession('s-legacy'));
        repository.listFinishedWithoutFinalization.mockResolvedValue([stored.get('s-legacy')!]);
      });

      it('records the session as failed with an explicit error, without starting a job', async () => {
        const service = buildService();

        await service.resumeInterruptedFinalizations();

        const finalization = stored.get('s-legacy')?.finalization;
        expect(finalization?.state).toBe('failed');
        expect(typeof finalization?.jobId).toBe('string');
        expect(finalization?.jobId).not.toBe('');
        expect(Number.isNaN(Date.parse(finalization?.updatedAt ?? ''))).toBe(false);
        expect(typeof finalization?.error).toBe('string');
        expect(finalization?.error?.trim()).not.toBe('');
        expect(finalization).not.toHaveProperty('result');

        expect(staging.promoteSession).not.toHaveBeenCalled();
        expect(finalizer.rebuildFromStored).not.toHaveBeenCalled();
        expect(service.getJobBySessionId('s-legacy')).toBeUndefined();
        expect(service.getQueueStats().totalJobs).toBe(0);
        expect(logger.warn).toHaveBeenCalledWith(
          expect.any(String),
          expect.objectContaining({ sessionId: 's-legacy' })
        );
      });

      it('leaves a completed session alone and still resumes a queued one', async () => {
        stored.set(
          's-done',
          baseSession('s-done', {
            finalization: {
              jobId: 'job-c',
              state: 'completed',
              updatedAt: '2026-12-01T10:00:00.000Z',
            },
          })
        );
        stored.set(
          's-queued',
          baseSession('s-queued', {
            finalization: {
              jobId: 'job-q',
              state: 'queued',
              updatedAt: '2026-12-01T10:00:00.000Z',
            },
          })
        );
        repository.listFinalizing.mockResolvedValue([stored.get('s-queued')!]);
        finalizer.rebuildFromStored.mockImplementation(() => new Promise(() => {}));
        const service = buildService();

        const resumed = await service.resumeInterruptedFinalizations();

        expect(resumed).toBe(1);
        expect(service.getJobStatus('job-q')?.sessionId).toBe('s-queued');
        await eventually(() => {
          expect(finalizer.rebuildFromStored).toHaveBeenCalledWith(
            's-queued',
            expect.any(Function),
            expect.any(Function)
          );
        });
        expect(finalizer.rebuildFromStored).not.toHaveBeenCalledWith(
          's-legacy',
          expect.anything(),
          expect.any(Function)
        );
        expect(stateOf('s-legacy')).toBe('failed');
        const savedIds = repository.save.mock.calls.map(([session]) => (session as Session).id);
        expect(savedIds).not.toContain('s-done');
        expect(stored.get('s-done')?.finalization).toEqual({
          jobId: 'job-c',
          state: 'completed',
          updatedAt: '2026-12-01T10:00:00.000Z',
        });
      });

      it('starts without error when the repository cannot list them', async () => {
        delete (repository as any).listFinishedWithoutFinalization;

        await expect(buildService().resumeInterruptedFinalizations()).resolves.toBe(0);
        expect(stored.get('s-legacy')?.finalization).toBeUndefined();
      });

      it('never throws when listing them fails', async () => {
        repository.listFinishedWithoutFinalization.mockRejectedValue(new Error('io'));

        await expect(buildService().resumeInterruptedFinalizations()).resolves.toBe(0);
      });
    });
  });

  describe('most recent job of a session', () => {
    it('returns the latest job and not an older failed one', async () => {
      jest
        .spyOn(SessionFinalizationJobService.prototype as any, 'appendHistory')
        .mockResolvedValue(undefined);
      finalizer.rebuildFromStored.mockRejectedValueOnce(new Error('boom'));
      const service = buildService();

      const failedJobId = await service.queueFinalization('s1');
      await expect(service.waitForJob(failedJobId, 5000)).rejects.toThrow('boom');
      finalizer.rebuildFromStored.mockImplementation(() => new Promise(() => {}));
      const retryJobId = await service.queueFinalization('s1');

      expect(retryJobId).not.toBe(failedJobId);
      expect(service.getJobBySessionId('s1')?.jobId).toBe(retryJobId);
    });
  });

  describe('queueFinalization idempotence', () => {
    it('returns the active job instead of creating a second one', async () => {
      finalizer.rebuildFromStored.mockImplementation(() => new Promise(() => {}));
      const service = buildService();

      const [first, second] = await Promise.all([
        service.queueFinalization('s1'),
        service.queueFinalization('s1'),
      ]);

      expect(second).toBe(first);
      expect(service.getQueueStats().totalJobs).toBe(1);
    });

    it('keeps the given job id when it is queued again with that id', async () => {
      finalizer.rebuildFromStored.mockImplementation(() => new Promise(() => {}));
      const service = buildService();

      const first = await service.queueFinalization('s1', 'job-fixed');
      const second = await service.queueFinalization('s1', 'job-fixed');

      expect(first).toBe('job-fixed');
      expect(second).toBe('job-fixed');
      expect(service.getQueueStats().totalJobs).toBe(1);
    });
  });

  describe('reconcileFinalization', () => {
    it('reports the in-memory job state when the job is known', async () => {
      finalizer.rebuildFromStored.mockImplementation(() => new Promise(() => {}));
      const service = buildService();
      await service.queueFinalization('s1', 'job-1');

      const reconciled = await service.reconcileFinalization('s1', {
        jobId: 'job-1',
        state: 'completed',
      });

      const job = service.getJobStatus('job-1');
      expect(reconciled.jobId).toBe('job-1');
      expect(job).toBeDefined();
      expect(['queued', 'processing']).toContain(reconciled.state);
      expect(reconciled.state).not.toBe('completed');
    });

    it.each(['queued', 'processing'] as const)(
      'requeues with the same job id when the job is lost and the disk says %s',
      async (state) => {
        finalizer.rebuildFromStored.mockImplementation(() => new Promise(() => {}));
        const service = buildService();

        const reconciled = await service.reconcileFinalization('s1', { jobId: 'job-1', state });

        expect(reconciled).toEqual({ jobId: 'job-1', state: 'queued' });
        expect(service.getJobStatus('job-1')?.sessionId).toBe('s1');
      }
    );

    it('answers from the disk when the job is gone and the finalization completed', async () => {
      const service = buildService();

      const reconciled = await service.reconcileFinalization('s1', {
        jobId: 'job-1',
        state: 'completed',
      });

      expect(reconciled).toEqual({ jobId: 'job-1', state: 'completed' });
      expect(service.getQueueStats().totalJobs).toBe(0);
    });
  });

  describe('order of the terminal state', () => {
    const stubSteps = () => {
      for (const name of [
        'validatePostPromotion',
        'rebuildProductionHtmlIndexes',
        'rebuildProductionSearchIndex',
        'appendHistory',
      ]) {
        jest
          .spyOn(SessionFinalizationJobService.prototype as any, name)
          .mockResolvedValue(undefined);
      }
      jest
        .spyOn(SessionFinalizationJobService.prototype as any, 'loadStagingRoutes')
        .mockResolvedValue([]);
    };

    it('records completed before the listeners are told that the job is completed', async () => {
      stubSteps();
      const service = buildService();
      const seen: Array<{ status: string; recorded?: string }> = [];
      service.subscribe('job-order', (job) => {
        seen.push({ status: job.status, recorded: stateOf('s1') });
      });

      await service.queueFinalization('s1', 'job-order');
      await service.waitForJob('job-order', 5000);

      const terminal = seen.find((entry) => entry.status === 'completed');
      expect(terminal?.recorded).toBe('completed');
    });

    it('records failed before the listeners are told that the job failed', async () => {
      jest
        .spyOn(SessionFinalizationJobService.prototype as any, 'appendHistory')
        .mockResolvedValue(undefined);
      finalizer.rebuildFromStored.mockRejectedValue(new Error('boom'));
      const service = buildService();
      const seen: Array<{ status: string; recorded?: string }> = [];
      service.subscribe('job-order-f', (job) => {
        seen.push({ status: job.status, recorded: stateOf('s1') });
      });

      await service.queueFinalization('s1', 'job-order-f');
      await expect(service.waitForJob('job-order-f', 5000)).rejects.toThrow('boom');

      const terminal = seen.find((entry) => entry.status === 'failed');
      expect(terminal?.recorded).toBe('failed');
    });

    it('records the result of the job with the completed state', async () => {
      stubSteps();
      const promotionStats = {
        notesPublished: 1,
        notesDeduplicated: 2,
        notesDeleted: 0,
        assetsPublished: 0,
        assetsDeduplicated: 3,
      };
      staging.promoteSession.mockResolvedValue(promotionStats as any);
      const service = buildService();

      const jobId = await service.queueFinalization('s1');
      await service.waitForJob(jobId, 5000);

      const finalization = stored.get('s1')?.finalization;
      expect(finalization?.state).toBe('completed');
      expect(finalization?.result).toMatchObject({
        notesProcessed: 1,
        assetsProcessed: 0,
        promotionStats,
      });
      expect(finalization?.result).toEqual(service.getJobStatus(jobId)?.result);
      expect(finalization).not.toHaveProperty('error');
    });

    it('records the error message with the failed state, and no result', async () => {
      jest
        .spyOn(SessionFinalizationJobService.prototype as any, 'appendHistory')
        .mockResolvedValue(undefined);
      finalizer.rebuildFromStored.mockRejectedValue(new Error('boom'));
      const service = buildService();

      const jobId = await service.queueFinalization('s1');
      await expect(service.waitForJob(jobId, 5000)).rejects.toThrow('boom');

      const finalization = stored.get('s1')?.finalization;
      expect(finalization?.state).toBe('failed');
      expect(finalization?.error).toContain('boom');
      expect(finalization).not.toHaveProperty('result');
    });

    it('records neither a result nor an error with an intermediate state', async () => {
      stored.set(
        's1',
        baseSession('s1', {
          finalization: {
            jobId: 'job-old',
            state: 'failed',
            updatedAt: '2026-12-01T10:00:00.000Z',
            error: 'old failure',
          },
        })
      );
      finalizer.rebuildFromStored.mockImplementation(() => new Promise(() => {}));

      await buildService().queueFinalization('s1');

      await eventually(() => {
        expect(stateOf('s1')).toBe('processing');
      });
      const intermediate = repository.save.mock.calls
        .map(([session]) => (session as Session).finalization)
        .filter((record) => record?.state === 'queued' || record?.state === 'processing');
      expect(intermediate.length).toBeGreaterThan(0);
      for (const record of intermediate) {
        expect(record).not.toHaveProperty('result');
        expect(record).not.toHaveProperty('error');
      }
    });
  });

  describe('lifetime of the stored raw notes', () => {
    const stubSuccessfulSteps = () => {
      for (const name of [
        'validatePostPromotion',
        'rebuildProductionHtmlIndexes',
        'rebuildProductionSearchIndex',
        'appendHistory',
      ]) {
        jest
          .spyOn(SessionFinalizationJobService.prototype as any, name)
          .mockResolvedValue(undefined);
      }
      jest
        .spyOn(SessionFinalizationJobService.prototype as any, 'loadStagingRoutes')
        .mockResolvedValue([]);
    };

    it('keeps the raw notes when the job fails, so that a replayed finish can rebuild', async () => {
      jest
        .spyOn(SessionFinalizationJobService.prototype as any, 'appendHistory')
        .mockResolvedValue(undefined);
      finalizer.rebuildFromStored.mockRejectedValue(new Error('boom'));
      const service = buildService();

      const jobId = await service.queueFinalization('s1');
      await expect(service.waitForJob(jobId, 5000)).rejects.toThrow('boom');

      expect(finalizer.clearStoredNotes).not.toHaveBeenCalled();
    });

    it('clears the raw notes only once the completed state is recorded', async () => {
      stubSuccessfulSteps();
      let stateWhenCleared: string | undefined;
      finalizer.clearStoredNotes.mockImplementation(async () => {
        stateWhenCleared = stateOf('s1');
      });
      const service = buildService();

      const jobId = await service.queueFinalization('s1');
      await service.waitForJob(jobId, 5000);

      expect(finalizer.clearStoredNotes).toHaveBeenCalledWith('s1');
      expect(stateWhenCleared).toBe('completed');
    });

    it('does not fail the job when the raw notes cannot be cleared', async () => {
      stubSuccessfulSteps();
      finalizer.clearStoredNotes.mockRejectedValue(new Error('EBUSY'));
      const service = buildService();

      const jobId = await service.queueFinalization('s1');
      await service.waitForJob(jobId, 5000);

      expect(stateOf('s1')).toBe('completed');
      expect(logger.warn).toHaveBeenCalled();
    });
    it('keeps the staging until the completed state is recorded, then releases it', async () => {
      stubSuccessfulSteps();
      let stateWhenReleased: string | undefined;
      staging.releaseStaging.mockImplementation(async () => {
        stateWhenReleased = stateOf('s1');
      });
      const service = buildService();

      const jobId = await service.queueFinalization('s1');
      await service.waitForJob(jobId, 5000);

      expect(staging.promoteSession).toHaveBeenCalledWith(
        's1',
        [],
        undefined,
        undefined,
        expect.any(String),
        {
          keepStaging: true,
          deletionGuard: { maxRatio: 0, emptyVault: false, allowed: false },
          allowEmptyStaging: false,
        }
      );
      expect(staging.releaseStaging).toHaveBeenCalledWith('s1');
      expect(stateWhenReleased).toBe('completed');
    });

    it('reuses the target revision of an interrupted promotion of the session', async () => {
      stubSuccessfulSteps();
      staging.readPromotionIntent.mockResolvedValue({
        sessionId: 's1',
        targetRevision: 'rev-kept',
      });
      const service = buildService();

      const jobId = await service.queueFinalization('s1');
      await service.waitForJob(jobId, 5000);

      expect(staging.readPromotionIntent).toHaveBeenCalledWith('s1');
      expect(staging.promoteSession.mock.calls[0][4]).toBe('rev-kept');
      expect(service.getJobStatus(jobId)?.result?.contentRevision).toBe('rev-kept');
    });

    it('fails the session with a publish-again message when its base revision is stale', async () => {
      stubSuccessfulSteps();
      stored.set('s1', baseSession('s1', { baseRevision: 'rev-0' }));
      staging.promoteSession.mockRejectedValue(new StaleBaseRevisionError('rev-0', 'rev-9'));
      const service = buildService();

      const jobId = await service.queueFinalization('s1');
      await expect(service.waitForJob(jobId, 5000)).rejects.toThrow(/publish again/);

      expect(staging.promoteSession.mock.calls[0][5]).toMatchObject({ baseRevision: 'rev-0' });
      expect(stored.get('s1')?.finalization).toMatchObject({
        state: 'failed',
        error: expect.stringMatching(/^STALE_BASE_REVISION: .*publish again/),
      });
      expect(service.getJobStatus(jobId)?.error).toMatch(/^STALE_BASE_REVISION: /);
    });

    it('keeps the staging when the job fails, so that a replay can promote again', async () => {
      jest
        .spyOn(SessionFinalizationJobService.prototype as any, 'appendHistory')
        .mockResolvedValue(undefined);
      finalizer.rebuildFromStored.mockRejectedValue(new Error('boom'));
      const service = buildService();

      const jobId = await service.queueFinalization('s1');
      await expect(service.waitForJob(jobId, 5000)).rejects.toThrow('boom');

      expect(staging.releaseStaging).not.toHaveBeenCalled();
    });

    it('keeps the raw notes and the staging when the completed state cannot be recorded', async () => {
      stubSuccessfulSteps();
      repository.save.mockImplementation(async (session: Session) => {
        if (session.finalization?.state === 'completed') {
          throw new Error('EIO');
        }
        stored.set(session.id, structuredClone(session));
      });
      const service = buildService();

      const jobId = await service.queueFinalization('s1');
      await service.waitForJob(jobId, 5000);

      expect(stateOf('s1')).not.toBe('completed');
      expect(finalizer.clearStoredNotes).not.toHaveBeenCalled();
      expect(staging.releaseStaging).not.toHaveBeenCalled();
      expect(logger.warn).toHaveBeenCalled();
    });

    it('does not fail the job when the staging cannot be released', async () => {
      stubSuccessfulSteps();
      staging.releaseStaging.mockRejectedValue(new Error('EBUSY'));
      const service = buildService();

      const jobId = await service.queueFinalization('s1');
      await service.waitForJob(jobId, 5000);

      expect(stateOf('s1')).toBe('completed');
      expect(logger.warn).toHaveBeenCalled();
    });
  });

  describe('routes kept by the promotion', () => {
    // The production and staging manifests are real files in a temporary content root.
    // The plugin sends vault paths (`Notes/Ma Page.md`); the server alone knows the routes.
    let contentRoot: string;

    const page = (route: string, vaultPath?: string): ManifestPage => ({
      id: route,
      title: route,
      slug: Slug.fromRoute(route),
      route,
      publishedAt: new Date('2026-12-01T10:00:00Z'),
      ...(vaultPath === undefined ? {} : { vaultPath }),
    });

    const writeManifest = async (root: string, pages: ManifestPage[]) => {
      const manifest: Manifest = {
        sessionId: 'previous',
        createdAt: new Date('2026-12-01T10:00:00Z'),
        lastUpdatedAt: new Date('2026-12-01T10:00:00Z'),
        pages,
      };
      await new ManifestFileSystem(root).save(manifest);
    };

    const givenProduction = (pages: ManifestPage[]) => writeManifest(contentRoot, pages);
    const givenStaging = (pages: ManifestPage[]) =>
      writeManifest(path.join(contentRoot, '.staging', 's1'), pages);

    const stubStepsAroundPromotion = () => {
      for (const name of [
        'validatePostPromotion',
        'rebuildProductionHtmlIndexes',
        'rebuildProductionSearchIndex',
        'appendHistory',
      ]) {
        jest
          .spyOn(SessionFinalizationJobService.prototype as any, name)
          .mockResolvedValue(undefined);
      }
    };

    /** Routes passed to promoteSession, without duplicates and in a stable order. */
    const keptRoutes = () => {
      const routes = staging.promoteSession.mock.calls[0][1] as string[] | undefined;
      return routes === undefined ? undefined : [...new Set(routes)].sort();
    };

    const finalize = async (extra: Partial<Session>) => {
      stored.set('s1', baseSession('s1', extra));
      const service = buildService();
      const jobId = await service.queueFinalization('s1');
      await service.waitForJob(jobId, 5000);
    };

    beforeEach(async () => {
      contentRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'finalization-routes-'));
      (staging as any).contentRootPath = contentRoot;
      staging.contentStagingPath.mockImplementation((sessionId: string) =>
        path.join(contentRoot, '.staging', sessionId)
      );
      stubStepsAroundPromotion();
    });

    afterEach(async () => {
      await fs.rm(contentRoot, { recursive: true, force: true });
    });

    it('keeps a production page that is still in the vault when only another note is sent', async () => {
      await givenProduction([page('/a', 'A.md'), page('/b', 'B.md')]);
      await givenStaging([page('/a', 'A.md')]);

      await finalize({ vaultPaths: ['A.md', 'B.md'] });

      expect(keptRoutes()).toEqual(['/a', '/b']);
    });

    it('drops a production page whose vault path is no longer sent, so that a real deletion is applied', async () => {
      await givenProduction([page('/a', 'A.md'), page('/b', 'B.md')]);
      await givenStaging([page('/a', 'A.md')]);

      await finalize({ vaultPaths: ['A.md'] });

      expect(keptRoutes()).toEqual(['/a']);
      expect(keptRoutes()).not.toContain('/b');
    });

    it('keeps only the staging and the pages without vault path when the vault path list is empty', async () => {
      await givenProduction([
        page('/a', 'A.md'),
        page('/b', 'B.md'),
        page('/legacy'), // published before vault paths were recorded
      ]);
      await givenStaging([page('/c', 'C.md')]);

      await finalize({ vaultPaths: [] });

      expect(keptRoutes()).toEqual(['/c', '/legacy']);
    });

    it('always keeps a production page that has no vault path', async () => {
      await givenProduction([page('/a', 'A.md'), page('/legacy')]);
      await givenStaging([page('/a', 'A.md')]);

      await finalize({ vaultPaths: ['A.md'] });

      expect(keptRoutes()).toEqual(['/a', '/legacy']);
    });

    it('translates a vault path into the server route of the page, which differs from it', async () => {
      await givenProduction([page('/a', 'A.md'), page('/notes/ma-page', 'Notes/Ma Page.md')]);
      await givenStaging([page('/a', 'A.md')]);

      await finalize({ vaultPaths: ['A.md', 'Notes/Ma Page.md'] });

      expect(keptRoutes()).toEqual(['/a', '/notes/ma-page']);
      expect(keptRoutes()).not.toContain('Notes/Ma Page.md');
    });

    it('drops the old route of a sent note whose route changed while its vault path stayed the same', async () => {
      await givenProduction([page('/old/a', 'A.md')]);
      await givenStaging([page('/new/a', 'A.md')]);

      await finalize({ vaultPaths: ['A.md'] });

      expect(keptRoutes()).toEqual(['/new/a']);
      expect(keptRoutes()).not.toContain('/old/a');
    });

    it('drops the old route of a sent note and keeps an unchanged note that was not sent', async () => {
      await givenProduction([page('/old/a', 'A.md'), page('/b', 'B.md')]);
      await givenStaging([page('/new/a', 'A.md')]);

      await finalize({ vaultPaths: ['A.md', 'B.md'] });

      expect(keptRoutes()).toEqual(['/b', '/new/a']);
      expect(keptRoutes()).not.toContain('/old/a');
    });

    it('drops the deduplicated route of a sent note whose slug no longer collides in the staging', async () => {
      // Only B/intro.md is sent: in the staging it takes `/x/intro`, its production route was
      // `/x/intro-1`. This test checks only the route list: `/x/intro` is in it, from the staging
      // page of B and from the production page of A. Which page the promotion keeps at
      // `/x/intro` is the promotion's concern and is not checked here.
      await givenProduction([page('/x/intro', 'A/intro.md'), page('/x/intro-1', 'B/intro.md')]);
      await givenStaging([page('/x/intro', 'B/intro.md')]);

      await finalize({ vaultPaths: ['A/intro.md', 'B/intro.md'] });

      expect(keptRoutes()).toEqual(['/x/intro']);
      expect(keptRoutes()).not.toContain('/x/intro-1');
    });

    it('keeps the staging routes on a first publication, when there is no production manifest', async () => {
      await givenStaging([page('/a', 'A.md')]);

      await finalize({ vaultPaths: ['A.md'] });

      expect(keptRoutes()).toEqual(['/a']);
    });

    it('falls back on the staging routes with a warning when the client sent no vault paths', async () => {
      const loadStagingRoutes = jest.spyOn(
        SessionFinalizationJobService.prototype as any,
        'loadStagingRoutes'
      );
      await givenProduction([page('/a', 'A.md'), page('/b', 'B.md')]);
      await givenStaging([page('/a', 'A.md')]);

      await finalize({});

      expect(loadStagingRoutes).toHaveBeenCalledWith('s1');
      expect(keptRoutes()).toEqual(['/a']);
      expect(logger.warn).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({ sessionId: 's1' })
      );
    });

    it('uses the vault paths recorded on the session when an interrupted finalization resumes', async () => {
      await givenProduction([page('/a', 'A.md'), page('/b', 'B.md')]);
      await givenStaging([page('/a', 'A.md')]);
      stored.set(
        's1',
        baseSession('s1', {
          vaultPaths: ['A.md', 'B.md'],
          finalization: {
            jobId: 'job-1',
            state: 'processing',
            updatedAt: '2026-12-01T10:00:00.000Z',
            attempts: 1,
          },
        })
      );
      repository.listFinalizing.mockResolvedValue([stored.get('s1')!]);
      const service = buildService();

      await service.resumeInterruptedFinalizations();
      await service.waitForJob('job-1', 5000);

      expect(keptRoutes()).toEqual(['/a', '/b']);
    });
  });

  describe('history write failures', () => {
    it('keeps a completed job completed when the history cannot be written', async () => {
      for (const name of [
        'validatePostPromotion',
        'rebuildProductionHtmlIndexes',
        'rebuildProductionSearchIndex',
      ]) {
        jest
          .spyOn(SessionFinalizationJobService.prototype as any, name)
          .mockResolvedValue(undefined);
      }
      jest
        .spyOn(SessionFinalizationJobService.prototype as any, 'loadStagingRoutes')
        .mockResolvedValue([]);
      jest
        .spyOn(SessionFinalizationJobService.prototype as any, 'writeHistoryEntry')
        .mockRejectedValue(new Error('ENOSPC'));
      const service = buildService();

      const jobId = await service.queueFinalization('s1');
      await service.waitForJob(jobId, 5000);

      expect(stateOf('s1')).toBe('completed');
      expect(service.getJobStatus(jobId)?.status).toBe('completed');
      expect(finalizer.clearStoredNotes).toHaveBeenCalledWith('s1');
    });

    it('still records a failed job when the history cannot be written', async () => {
      jest
        .spyOn(SessionFinalizationJobService.prototype as any, 'writeHistoryEntry')
        .mockRejectedValue(new Error('ENOSPC'));
      finalizer.rebuildFromStored.mockRejectedValue(new Error('boom'));
      const service = buildService();

      const jobId = await service.queueFinalization('s1');
      await expect(service.waitForJob(jobId, 5000)).rejects.toThrow('boom');

      expect(stateOf('s1')).toBe('failed');
    });
  });

  describe('reconcileFinalization with a failed in-memory job', () => {
    const failJob = async (service: SessionFinalizationJobService) => {
      jest
        .spyOn(SessionFinalizationJobService.prototype as any, 'appendHistory')
        .mockResolvedValue(undefined);
      finalizer.rebuildFromStored.mockRejectedValueOnce(new Error('boom'));
      const jobId = await service.queueFinalization('s1', 'job-1');
      await expect(service.waitForJob(jobId, 5000)).rejects.toThrow('boom');
    };

    it.each(['queued', 'processing'] as const)(
      'requeues the job when the disk still says %s because the failure could not be recorded',
      async (state) => {
        const service = buildService();
        await failJob(service);
        finalizer.rebuildFromStored.mockImplementation(() => new Promise(() => {}));

        const reconciled = await service.reconcileFinalization('s1', { jobId: 'job-1', state });

        expect(reconciled).toEqual({ jobId: 'job-1', state: 'queued' });
        expect(['pending', 'processing']).toContain(service.getJobStatus('job-1')?.status);
      }
    );

    it('keeps reporting failed when the disk agrees', async () => {
      const service = buildService();
      await failJob(service);

      const reconciled = await service.reconcileFinalization('s1', {
        jobId: 'job-1',
        state: 'failed',
      });

      expect(reconciled).toEqual({ jobId: 'job-1', state: 'failed' });
    });
  });

  describe('validation after the promotion', () => {
    let contentRoot: string;

    const page = (route: string): ManifestPage => ({
      id: route,
      title: route,
      slug: Slug.fromRoute(route),
      route,
      publishedAt: new Date('2026-12-01T10:00:00Z'),
    });

    beforeEach(async () => {
      contentRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'finalization-validate-'));
      (staging as any).contentRootPath = contentRoot;
    });

    afterEach(async () => {
      await fs.rm(contentRoot, { recursive: true, force: true });
    });

    const givenProduction = async (routes: string[], onDisk: string[]) => {
      const manifest: Manifest = {
        sessionId: 'previous',
        createdAt: new Date('2026-12-01T10:00:00Z'),
        lastUpdatedAt: new Date('2026-12-01T10:00:00Z'),
        contentRevision: 'rev-1',
        pages: routes.map((route) => page(route)),
      };
      await new ManifestFileSystem(contentRoot).save(manifest);
      for (const route of onDisk) {
        const file = path.join(contentRoot, `${route.replace(/^\//, '')}.html`);
        await fs.mkdir(path.dirname(file), { recursive: true });
        await fs.writeFile(file, '<p>page</p>', 'utf8');
      }
    };

    const validate = () =>
      (buildService() as any).validatePostPromotion(
        contentRoot,
        'rev-1',
        [] as string[]
      ) as Promise<void>;

    it('does not read the pages that are on disk', async () => {
      await givenProduction(['/a', '/docs/b'], ['/a', '/docs/b']);
      const readFile = jest.spyOn(fs, 'readFile');

      await validate();

      const readPages = readFile.mock.calls.filter(([file]) => String(file).endsWith('.html'));
      expect(readPages).toHaveLength(0);
    });

    it('fails when the file of a published page is a directory', async () => {
      await givenProduction(['/a'], []);
      await fs.mkdir(path.join(contentRoot, 'a.html'));

      await expect(validate()).rejects.toThrow('1 published page(s) missing on disk: /a');
    });
    it('fails when a published page is missing on disk', async () => {
      await givenProduction(['/a', '/docs/b'], ['/a']);

      await expect(validate()).rejects.toThrow('1 published page(s) missing on disk: /docs/b');
    });
  });
});
