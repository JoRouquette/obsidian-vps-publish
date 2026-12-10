/**
 * Session Finalization Job Service
 * Offloads heavy session finalization work to background processing
 * Returns 202 Accepted immediately, allowing clients to poll for status
 */

import { randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';

import { type SessionRepository } from '@core-application';
import {
  type ContentSearchIndex,
  FINALIZATION_PHASE_PROGRESS,
  type FinalizationPhase,
  type LoggerPort,
  type PromotionStats,
  type SessionFinalizationState,
} from '@core-domain';

import { ManifestFileSystem } from '../filesystem/manifest-file-system';
import { type StagingManager } from '../filesystem/staging-manager';
import { ContentSearchIndexer } from '../search/content-search-indexer';
import { type SessionFinalizerService } from './session-finalizer.service';

export interface FinalizationJob {
  jobId: string;
  sessionId: string;
  status: 'pending' | 'processing' | 'completed' | 'failed';
  progress: number; // 0-100
  phase?: FinalizationPhase;
  phaseTimings?: Partial<Record<FinalizationPhase, number>>;
  contentRevision?: string;
  createdAt: Date;
  startedAt?: Date;
  completedAt?: Date;
  error?: string;
  result?: {
    notesProcessed: number;
    assetsProcessed: number;
    promotionStats?: PromotionStats;
    /** Unique revision identifier for this publication. */
    contentRevision?: string;
    finalizationTimings?: Partial<Record<FinalizationPhase, number>>;
  };
}

export interface FinalizationJobHistoryEntry {
  jobId: string;
  sessionId: string;
  status: FinalizationJob['status'];
  progress: number;
  phase?: FinalizationPhase;
  phaseTimings?: Partial<Record<FinalizationPhase, number>>;
  contentRevision?: string;
  createdAt: string;
  startedAt?: string;
  completedAt?: string;
  error?: string;
  result?: FinalizationJob['result'];
}

export type FinalizationJobListener = (job: FinalizationJob) => void;

/** Total runs of a finalization (the first one included) after which a restart stops resuming it. */
const MAX_FINALIZATION_ATTEMPTS = 3;

export class SessionFinalizationJobService {
  private jobs: Map<string, FinalizationJob> = new Map();
  private processingQueue: string[] = [];
  private activeJobs = 0;
  private maxConcurrentJobs: number;
  private completionCallbacks: Array<() => Promise<void>> = [];
  private readonly historyFilePath: string;
  private readonly listenersByJobId = new Map<string, Set<FinalizationJobListener>>();

  constructor(
    private readonly sessionFinalizer: SessionFinalizerService,
    private readonly stagingManager: StagingManager,
    private readonly sessionRepository: SessionRepository,
    private readonly logger?: LoggerPort,
    maxConcurrentJobs?: number
  ) {
    this.maxConcurrentJobs = maxConcurrentJobs ?? 5;
    this.historyFilePath = path.join(
      this.stagingManager.contentRootPath,
      '.admin',
      'finalization-history.jsonl'
    );
  }

  /**
   * Register a callback to be called when a job completes successfully.
   * Used for content version updates after publication.
   */
  onJobCompleted(callback: () => Promise<void>): void {
    this.completionCallbacks.push(callback);
  }

  /**
   * Queue a session finalization job
   * Returns job ID immediately for status polling
   */
  async queueFinalization(
    sessionId: string,
    existingJobId?: string,
    options?: { vaultPaths?: string[] }
  ): Promise<string> {
    // One active job per session: a second finish arriving while the first one is queued or
    // running gets that job back. This check and the registration below run without awaiting,
    // so two simultaneous calls cannot both pass it.
    const activeJob = this.getActiveJob(existingJobId) ?? this.findActiveJobBySessionId(sessionId);
    if (activeJob) {
      this.logger?.info('[JOB] Finalization already active for the session, nothing queued', {
        sessionId,
        jobId: activeJob.jobId,
      });
      return activeJob.jobId;
    }

    const jobId = existingJobId ?? randomUUID();

    // Stored before the job exists: a replay after a restart reads it back from disk.
    if (options?.vaultPaths && options.vaultPaths.length > 0) {
      await this.stagingManager.saveVaultPaths(sessionId, options.vaultPaths);
    }

    const job: FinalizationJob = {
      jobId,
      sessionId,
      status: 'pending',
      progress: 0,
      phase: 'queued',
      phaseTimings: {},
      createdAt: new Date(),
    };

    this.jobs.set(jobId, job);
    await this.persistFinalization(sessionId, jobId, 'queued');
    this.processingQueue.push(jobId);
    this.notifyListeners(job);

    this.logger?.info('[JOB] Finalization job queued', {
      jobId,
      sessionId,
      queueLength: this.processingQueue.length,
    });

    // Start processing if not already running
    void this.processQueue();

    return jobId;
  }

  /**
   * Reconciles what the session file says about a finalization with the jobs held in memory,
   * for a finish that is replayed: the in-memory job wins, a job lost by a restart is queued
   * again under the same id, and a settled finalization is reported as stored.
   */
  async reconcileFinalization(
    sessionId: string,
    persisted: { jobId: string; state: SessionFinalizationState }
  ): Promise<{ jobId: string; state: SessionFinalizationState }> {
    const job = this.jobs.get(persisted.jobId);
    const unsettledOnDisk = persisted.state === 'queued' || persisted.state === 'processing';

    if (job) {
      // The job failed in memory but the failure never reached the disk (the session file still
      // says queued or processing): it gets another chance instead of a failed answer for good.
      if (job.status !== 'failed' || !unsettledOnDisk) {
        return { jobId: job.jobId, state: job.status === 'pending' ? 'queued' : job.status };
      }
    } else if (!unsettledOnDisk) {
      return persisted;
    }

    const jobId = await this.queueFinalization(sessionId, persisted.jobId);
    return { jobId, state: 'queued' };
  }

  /**
   * Re-queues the finalizations that a restart interrupted (state queued or processing in the
   * session file), keeping their job id so a client polling that id still finds its job.
   * The rebuild starts again from the stored raw notes.
   */
  async resumeInterruptedFinalizations(): Promise<number> {
    let resumed = 0;
    try {
      const sessions = (await this.sessionRepository.listFinalizing?.()) ?? [];
      for (const session of sessions) {
        const jobId = session.finalization?.jobId;
        if (!jobId || this.jobs.has(jobId)) {
          continue;
        }
        // A finalization that keeps killing the process must not be resumed at every restart: after
        // a few unsettled runs it is recorded as failed (notes and staging are kept for a replay).
        const attempts = session.finalization?.attempts ?? 0;
        if (attempts >= MAX_FINALIZATION_ATTEMPTS) {
          this.logger?.error('[JOB] Finalization abandoned after repeated interruptions', {
            sessionId: session.id,
            jobId,
            attempts,
          });
          await this.persistFinalization(session.id, jobId, 'failed');
          continue;
        }
        this.logger?.warn('[JOB] Resuming an interrupted finalization', {
          sessionId: session.id,
          jobId,
          previousState: session.finalization?.state,
        });
        await this.queueFinalization(session.id, jobId);
        resumed++;
      }
    } catch (error) {
      this.logger?.error('[JOB] Could not resume interrupted finalizations', {
        error: error instanceof Error ? error.message : String(error),
      });
    }
    return resumed;
  }

  /**
   * Get job status
   */
  getJobStatus(jobId: string): FinalizationJob | undefined {
    return this.jobs.get(jobId);
  }

  subscribe(jobId: string, listener: FinalizationJobListener): () => void {
    const listeners = this.listenersByJobId.get(jobId) ?? new Set<FinalizationJobListener>();
    listeners.add(listener);
    this.listenersByJobId.set(jobId, listeners);

    return () => {
      const currentListeners = this.listenersByJobId.get(jobId);
      if (!currentListeners) {
        return;
      }

      currentListeners.delete(listener);
      if (currentListeners.size === 0) {
        this.listenersByJobId.delete(jobId);
      }
    };
  }

  getListenerCount(jobId: string): number {
    return this.listenersByJobId.get(jobId)?.size ?? 0;
  }

  /**
   * Get the most recent job of a session: a finish retried after a failure creates a newer job
   * that must win over the failed one. Jobs are kept in creation order, so on equal dates the
   * later one wins.
   */
  getJobBySessionId(sessionId: string): FinalizationJob | undefined {
    let latest: FinalizationJob | undefined;
    for (const job of this.jobs.values()) {
      if (
        job.sessionId === sessionId &&
        (!latest || job.createdAt.getTime() >= latest.createdAt.getTime())
      ) {
        latest = job;
      }
    }
    return latest;
  }

  private getActiveJob(jobId: string | undefined): FinalizationJob | undefined {
    const job = jobId ? this.jobs.get(jobId) : undefined;
    return job && (job.status === 'pending' || job.status === 'processing') ? job : undefined;
  }

  private findActiveJobBySessionId(sessionId: string): FinalizationJob | undefined {
    for (const job of this.jobs.values()) {
      if (job.sessionId === sessionId && this.getActiveJob(job.jobId)) {
        return job;
      }
    }
    return undefined;
  }

  getRecentJobs(limit = 20): FinalizationJob[] {
    return [...this.jobs.values()]
      .sort((left, right) => right.createdAt.getTime() - left.createdAt.getTime())
      .slice(0, limit)
      .map((job) => ({
        ...job,
        createdAt: new Date(job.createdAt),
        startedAt: job.startedAt ? new Date(job.startedAt) : undefined,
        completedAt: job.completedAt ? new Date(job.completedAt) : undefined,
      }));
  }

  async getPersistedHistory(limit = 20): Promise<FinalizationJobHistoryEntry[]> {
    try {
      const raw = await fs.readFile(this.historyFilePath, 'utf8');
      return raw
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line.length > 0)
        .reverse()
        .map((line) => JSON.parse(line) as FinalizationJobHistoryEntry)
        .slice(0, limit);
    } catch (error) {
      const code = (error as { code?: string } | undefined)?.code;
      if (code !== 'ENOENT') {
        this.logger?.warn('[JOB] Failed to read persisted finalization history', {
          error: error instanceof Error ? error.message : String(error),
        });
      }
      return [];
    }
  }

  /**
   * Wait for job completion (blocking call with timeout)
   * Polls job status every 500ms until completed/failed or timeout
   * @param jobId - Job identifier
   * @param timeoutMs - Timeout in milliseconds (default: 120000 = 2 minutes)
   * @returns Completed job
   * @throws Error if job not found, timed out, or failed
   */
  async waitForJob(jobId: string, timeoutMs = 120000): Promise<FinalizationJob> {
    const job = this.jobs.get(jobId);
    if (!job) {
      throw new Error(`Job not found: ${jobId}`);
    }

    const startTime = Date.now();
    const pollIntervalMs = 500;

    while (true) {
      const currentJob = this.jobs.get(jobId);
      if (!currentJob) {
        throw new Error(`Job lost during wait: ${jobId}`);
      }

      if (currentJob.status === 'completed') {
        await new Promise((resolve) => setTimeout(resolve, 0));
        return currentJob;
      }

      if (currentJob.status === 'failed') {
        throw new Error(`Job failed: ${currentJob.error ?? 'Unknown error'}`);
      }

      const elapsed = Date.now() - startTime;
      if (elapsed >= timeoutMs) {
        throw new Error(`Job timeout after ${timeoutMs}ms: ${jobId}`);
      }

      // Wait before next poll
      await new Promise((resolve) => setTimeout(resolve, pollIntervalMs));
    }
  }

  /**
   * Process queued jobs with controlled parallelism (avoid excessive concurrent finalization)
   */
  private async processQueue(): Promise<void> {
    // Start as many jobs as allowed by concurrency limit
    while (this.processingQueue.length > 0 && this.activeJobs < this.maxConcurrentJobs) {
      const jobId = this.processingQueue.shift()!;
      const job = this.jobs.get(jobId);

      if (!job) {
        this.logger?.warn('[JOB] Job not found in queue', { jobId });
        continue;
      }

      this.activeJobs++;
      this.logger?.debug('[JOB] Starting job execution', {
        jobId,
        activeJobs: this.activeJobs,
        queueLength: this.processingQueue.length,
      });

      // Execute job asynchronously (non-blocking)
      this.executeJob(job)
        .then(() => {
          this.activeJobs--;
          this.logger?.debug('[JOB] Job execution completed', {
            jobId,
            activeJobs: this.activeJobs,
            queueLength: this.processingQueue.length,
          });
          // Continue processing queue if there are more jobs
          void this.processQueue();
        })
        .catch((err) => {
          this.activeJobs--;
          this.logger?.error('[JOB] Unexpected error in job execution', { jobId, err });
          // Continue processing queue even on error
          void this.processQueue();
        });
    }
  }

  /**
   * Execute a single finalization job
   */
  private async executeJob(job: FinalizationJob): Promise<void> {
    const startTime = Date.now();
    const contentRevision = randomUUID();
    let activePhase: FinalizationPhase = 'queued';
    let activePhaseStartedAt = job.createdAt.getTime();

    job.status = 'processing';
    job.startedAt = new Date();
    job.contentRevision = contentRevision;
    await this.persistFinalization(job.sessionId, job.jobId, 'processing');

    this.logger?.info('[JOB] Starting finalization job', {
      jobId: job.jobId,
      sessionId: job.sessionId,
      contentRevision,
      activeJobs: this.activeJobs,
      queueLength: this.processingQueue.length,
    });

    const flushActivePhaseTiming = () => {
      const durationMs = Math.max(0, Date.now() - activePhaseStartedAt);
      job.phaseTimings = {
        ...(job.phaseTimings ?? {}),
        [activePhase]: (job.phaseTimings?.[activePhase] ?? 0) + durationMs,
      };
      this.logger?.debug('[JOB] Finalization phase measured', {
        jobId: job.jobId,
        sessionId: job.sessionId,
        phase: activePhase,
        durationMs,
        contentRevision: job.contentRevision,
      });
    };

    const transitionToPhase = (phase: FinalizationPhase) => {
      if (phase === activePhase) {
        return;
      }

      flushActivePhaseTiming();
      activePhase = phase;
      activePhaseStartedAt = Date.now();
      this.setJobPhase(job, phase);
    };

    try {
      // STEP 0: Load session metadata and current staging routes.
      const session = await this.sessionRepository.findById(job.sessionId);
      const pipelineSignature = session?.pipelineSignature;

      // STEP 0.5: Validate upload completeness (informational, non-blocking)
      if (session) {
        const { notesPlanned, notesProcessed, assetsPlanned, assetsProcessed } = session;
        if (notesProcessed < notesPlanned || assetsProcessed < assetsPlanned) {
          this.logger?.warn('[JOB] Upload count mismatch detected', {
            contentRevision,
            sessionId: job.sessionId,
            notesPlanned,
            notesProcessed,
            assetsPlanned,
            assetsProcessed,
          });
        }
      }

      // STEP 1: Rebuild from stored notes (heaviest operation)
      const customIndexesHtml = await this.sessionFinalizer.rebuildFromStored(
        job.sessionId,
        transitionToPhase
      );

      const allCollectedRoutes = await this.loadCollectedRoutes(job.sessionId);

      // STEP 2: Promote staging to production (with deleted page detection and pipelineSignature injection)
      transitionToPhase('promoting_content');
      const promotionStats = await this.stagingManager.promoteSession(
        job.sessionId,
        allCollectedRoutes,
        pipelineSignature,
        session?.locale,
        contentRevision,
        // The staging stays until `completed` is recorded: a replay needs its assets.
        { keepStaging: true }
      );

      // STEP 2.5: Rebuild HTML indexes from PRODUCTION manifest (after merge)
      // CRITICAL: rebuildFromStored writes indexes to staging using only the
      // current session's pages. After promoteSession merges staging + production
      // manifests, we must regenerate indexes so they reflect ALL pages.
      transitionToPhase('rebuilding_indexes');
      await this.rebuildProductionHtmlIndexes(customIndexesHtml);

      // STEP 3: Rebuild search index from PRODUCTION manifest (after merge)
      // CRITICAL: This must happen AFTER promoteSession to include all pages
      // (staging pages + unchanged production pages from deduplication)
      await this.rebuildProductionSearchIndex(contentRevision);

      // STEP 4: Validate post-promotion consistency (manifest vs search index)
      transitionToPhase('validating_links');
      await this.validatePostPromotion();
      // Trigger completion callbacks before exposing the job as completed so
      // queue stats only count fully finalized publications.
      transitionToPhase('completing_publication');
      await this.triggerCompletionCallbacks();
      flushActivePhaseTiming();

      const completedAt = new Date();
      const result: FinalizationJob['result'] = {
        notesProcessed: session?.notesProcessed ?? 0,
        assetsProcessed: session?.assetsProcessed ?? 0,
        promotionStats,
        contentRevision,
        finalizationTimings: { ...(job.phaseTimings ?? {}) },
      };

      // Record the state before telling anyone: a client that reacts to the notification (a
      // retried finish, a status read) must find the same state on disk. The terminal fields of
      // the job become visible together with its status, in one synchronous block.
      const completedRecorded = await this.persistFinalization(
        job.sessionId,
        job.jobId,
        'completed'
      );
      job.progress = FINALIZATION_PHASE_PROGRESS.completed;
      job.phase = 'completed';
      job.result = result;
      job.completedAt = completedAt;
      job.status = 'completed';
      this.notifyListeners(job);
      if (completedRecorded) {
        // Only now is nothing left to replay: the raw notes and the staging can go.
        await this.releaseSessionResources(job.sessionId);
      } else {
        this.logger?.warn('[JOB] Completed state not recorded, raw notes and staging kept', {
          jobId: job.jobId,
          sessionId: job.sessionId,
        });
      }
      await this.appendHistory(job);

      const totalDuration = Date.now() - startTime;
      this.logger?.info('[JOB] Finalization job completed', {
        jobId: job.jobId,
        sessionId: job.sessionId,
        contentRevision,
        durationMs: totalDuration,
        phaseTimings: job.phaseTimings,
        activeJobs: this.activeJobs,
      });
    } catch (error) {
      if (job.status === 'completed') {
        // The publication is done and recorded: a late error must not turn it into a failure.
        this.logger?.error('[JOB] Error after the finalization completed', {
          jobId: job.jobId,
          sessionId: job.sessionId,
          error: error instanceof Error ? error.message : String(error),
        });
        return;
      }
      flushActivePhaseTiming();
      const failureMessage = error instanceof Error ? error.message : 'Unknown error';
      const failedAt = new Date();
      // Same rule as for completed: disk first, then the job fields and the listeners.
      await this.persistFinalization(job.sessionId, job.jobId, 'failed');
      job.error = failureMessage;
      job.completedAt = failedAt;
      job.phase = 'failed';
      job.progress = FINALIZATION_PHASE_PROGRESS.failed;
      job.status = 'failed';
      this.notifyListeners(job);
      await this.appendHistory(job);

      const totalDuration = Date.now() - startTime;
      this.logger?.error('[JOB] Finalization job failed', {
        jobId: job.jobId,
        sessionId: job.sessionId,
        contentRevision,
        error: job.error,
        durationMs: totalDuration,
        phaseTimings: job.phaseTimings,
      });
    }
  }

  /**
   * Records the job state in the session file. Never throws: the job itself must go on.
   * Returns false only when the write failed; a session that no longer exists has nothing to
   * resume, so there is nothing to record and nothing to protect either.
   */
  private async persistFinalization(
    sessionId: string,
    jobId: string,
    state: SessionFinalizationState
  ): Promise<boolean> {
    try {
      const session = await this.sessionRepository.findById(sessionId);
      if (!session) {
        return true;
      }
      // The count of unsettled runs follows the job across a resume (queued, processing) and starts
      // again from zero once the previous run is settled (a replayed finish after a failure).
      const previous = session.finalization;
      const unsettled = previous?.state === 'queued' || previous?.state === 'processing';
      const carried = unsettled ? (previous?.attempts ?? 0) : 0;
      await this.sessionRepository.save({
        ...session,
        finalization: {
          jobId,
          state,
          updatedAt: new Date().toISOString(),
          attempts: state === 'processing' ? carried + 1 : carried,
        },
      });
      return true;
    } catch (error) {
      this.logger?.warn('[JOB] Could not persist the finalization state', {
        sessionId,
        jobId,
        state,
        error: error instanceof Error ? error.message : String(error),
      });
      return false;
    }
  }

  /**
   * Clean up old completed/failed jobs (call periodically)
   */
  cleanupOldJobs(maxAgeMs: number = 3600000): void {
    const now = Date.now();
    let cleaned = 0;

    for (const [jobId, job] of this.jobs.entries()) {
      const isOld = job.completedAt && now - job.completedAt.getTime() > maxAgeMs;

      if (isOld) {
        this.jobs.delete(jobId);
        cleaned++;
      }
    }

    if (cleaned > 0) {
      this.logger?.debug('[JOB] Cleaned up old finalization jobs', {
        cleaned,
        remaining: this.jobs.size,
      });
    }
  }

  /**
   * Trigger all registered completion callbacks.
   * Called after successful job completion.
   */
  private async triggerCompletionCallbacks(): Promise<void> {
    if (this.completionCallbacks.length === 0) {
      return;
    }

    this.logger?.debug('[JOB] Triggering completion callbacks', {
      callbackCount: this.completionCallbacks.length,
    });

    for (const callback of this.completionCallbacks) {
      try {
        await callback();
      } catch (error) {
        this.logger?.error('[JOB] Error in completion callback', {
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }
  }

  /** Raw notes and staging are only needed to replay an unfinished job. Never throws. */
  private async releaseSessionResources(sessionId: string): Promise<void> {
    try {
      await this.sessionFinalizer.clearStoredNotes(sessionId);
    } catch (error) {
      this.logger?.warn('[JOB] Could not clear the stored raw notes', {
        sessionId,
        error: error instanceof Error ? error.message : String(error),
      });
    }
    try {
      await this.stagingManager.releaseStaging(sessionId);
    } catch (error) {
      this.logger?.warn('[JOB] Could not release the staging', {
        sessionId,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  /** The history is a trace of the job, never a step that can make it fail. Never throws. */
  private async appendHistory(job: FinalizationJob): Promise<void> {
    try {
      await this.writeHistoryEntry(job);
    } catch (error) {
      this.logger?.warn('[JOB] Could not write the finalization history', {
        jobId: job.jobId,
        sessionId: job.sessionId,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  private async writeHistoryEntry(job: FinalizationJob): Promise<void> {
    const entry: FinalizationJobHistoryEntry = {
      jobId: job.jobId,
      sessionId: job.sessionId,
      status: job.status,
      progress: job.progress,
      phase: job.phase,
      phaseTimings: job.phaseTimings,
      contentRevision: job.contentRevision,
      createdAt: job.createdAt.toISOString(),
      startedAt: job.startedAt?.toISOString(),
      completedAt: job.completedAt?.toISOString(),
      error: job.error,
      result: job.result,
    };

    await fs.mkdir(path.dirname(this.historyFilePath), { recursive: true });
    await fs.appendFile(this.historyFilePath, `${JSON.stringify(entry)}\n`, 'utf8');
  }

  private notifyListeners(job: FinalizationJob): void {
    const listeners = this.listenersByJobId.get(job.jobId);
    if (!listeners || listeners.size === 0) {
      return;
    }

    for (const listener of listeners) {
      try {
        listener(job);
      } catch (error) {
        this.logger?.warn('[JOB] Listener notification failed', {
          jobId: job.jobId,
          sessionId: job.sessionId,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }
  }

  private setJobPhase(job: FinalizationJob, phase: FinalizationPhase): void {
    this.setJobPhaseWithProgress(job, phase, FINALIZATION_PHASE_PROGRESS[phase]);
  }

  private setJobPhaseWithProgress(
    job: FinalizationJob,
    phase: FinalizationPhase,
    progress: number
  ): void {
    job.phase = phase;
    job.progress = progress;
    this.notifyListeners(job);
  }

  /**
   * Rebuild the search index from the PRODUCTION manifest.
   * Called after promoteSession() to ensure all pages (including dedup'd ones) are indexed.
   */
  private async rebuildProductionSearchIndex(contentRevision?: string): Promise<void> {
    const contentRoot = this.stagingManager.contentRootPath;
    const manifestStorage = new ManifestFileSystem(contentRoot, this.logger);
    const manifest = await manifestStorage.load();

    if (!manifest) {
      this.logger?.warn('[JOB] No production manifest found; skipping search index rebuild');
      return;
    }

    const indexer = new ContentSearchIndexer(contentRoot, this.logger);
    await indexer.build(manifest, contentRevision);
    this.logger?.info('[JOB] Production search index rebuilt', {
      pageCount: manifest.pages.length,
      contentRevision,
    });
  }

  /**
   * Rebuild HTML index files (root + folder indexes) from the PRODUCTION manifest.
   * Called after promoteSession() so indexes reflect all pages (staging + production merged).
   */
  private async rebuildProductionHtmlIndexes(
    customIndexesHtml?: Map<string, string>
  ): Promise<void> {
    const contentRoot = this.stagingManager.contentRootPath;
    const manifestStorage = new ManifestFileSystem(contentRoot, this.logger);
    const manifest = await manifestStorage.load();

    if (!manifest) {
      this.logger?.warn('[JOB] No production manifest found; skipping HTML index rebuild');
      return;
    }

    await manifestStorage.rebuildIndex(manifest, customIndexesHtml);
    this.logger?.info('[JOB] Production HTML indexes rebuilt', {
      pageCount: manifest.pages.length,
    });
  }

  /**
   * Routes of the notes that are still in the vault, used by the promotion to tell a deleted note
   * from an unchanged one. The staging only holds the notes of this publication, so without the
   * vault inventory the promotion must not conclude anything: it gets undefined and keeps every
   * published page (an old plugin sends no inventory).
   */
  private async loadCollectedRoutes(sessionId: string): Promise<string[] | undefined> {
    const vaultPaths = await this.stagingManager.loadVaultPaths(sessionId);
    if (!vaultPaths || vaultPaths.length === 0) {
      return undefined;
    }

    const stagingManifest = await new ManifestFileSystem(
      this.stagingManager.contentStagingPath(sessionId),
      this.logger
    ).load();
    const productionManifest = await new ManifestFileSystem(
      this.stagingManager.contentRootPath,
      this.logger
    ).load();

    const inVault = new Set(vaultPaths);
    const stagingPages = stagingManifest?.pages ?? [];
    const stagingRoutes = new Set(stagingPages.map((page) => page.route));
    const stagingVaultPaths = new Set(stagingPages.flatMap((page) => page.vaultPath ?? []));
    const routes = new Set<string>();
    for (const page of stagingPages) {
      if (page.route) routes.add(page.route);
    }
    for (const page of productionManifest?.pages ?? []) {
      if (!page.route) continue;
      // A note re-uploaded under another route (folder settings changed) replaces the page it
      // had: the previous route is not an unchanged page and must go.
      const replaced =
        !!page.vaultPath && stagingVaultPaths.has(page.vaultPath) && !stagingRoutes.has(page.route);
      // A page without a vault path cannot be matched to the inventory: it is kept.
      if (!replaced && (!page.vaultPath || inVault.has(page.vaultPath))) {
        routes.add(page.route);
      }
    }
    return routes.size > 0 ? [...routes] : undefined;
  }

  /**
   * Validate post-promotion consistency between manifest and search index.
   * Logs a warning if there's a mismatch but doesn't fail the job.
   */
  private async validatePostPromotion(): Promise<void> {
    const contentRoot = this.stagingManager.contentRootPath;

    try {
      // Load manifest
      const manifestStorage = new ManifestFileSystem(contentRoot, this.logger);
      const manifest = await manifestStorage.load();

      if (!manifest) {
        this.logger?.warn('[JOB] Validation skipped: no production manifest found');
        return;
      }

      // Load search index
      const indexPath = path.join(contentRoot, '_search-index.json');
      const indexRaw = await fs.readFile(indexPath, 'utf8');
      const searchIndex = JSON.parse(indexRaw) as ContentSearchIndex;

      // Compare counts
      const manifestPageCount = manifest.pages.length;
      const indexEntryCount = searchIndex.entries.length;

      if (manifestPageCount === indexEntryCount) {
        this.logger?.debug('[JOB] Post-promotion validation passed', {
          manifestPages: manifestPageCount,
          indexEntries: indexEntryCount,
        });
      } else {
        this.logger?.warn('[JOB] Post-promotion validation: manifest/index mismatch', {
          manifestPages: manifestPageCount,
          indexEntries: indexEntryCount,
          delta: manifestPageCount - indexEntryCount,
          missingRoutes: manifest.pages
            .filter((p) => !searchIndex.entries.some((e) => e.route === p.route))
            .map((p) => p.route)
            .slice(0, 10), // Log first 10 missing routes for debugging
        });
      }
    } catch (error) {
      // Non-fatal: log and continue
      this.logger?.warn('[JOB] Post-promotion validation failed', {
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  /**
   * Get queue statistics
   */
  getQueueStats() {
    const stats = {
      totalJobs: this.jobs.size,
      pending: 0,
      processing: 0,
      completed: 0,
      failed: 0,
      queueLength: this.processingQueue.length,
      activeJobs: 0,
      maxConcurrentJobs: this.maxConcurrentJobs,
    };

    for (const job of this.jobs.values()) {
      stats[job.status]++;
    }

    stats.activeJobs = stats.processing;

    return stats;
  }
}
