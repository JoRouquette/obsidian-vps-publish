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
  type BrokenLink,
  type ContentSearchIndex,
  type CustomIndexConfig,
  FINALIZATION_PHASE_PROGRESS,
  type FinalizationPhase,
  type LoggerPort,
  type ManifestPage,
  type Session,
  type SessionFinalizationResult,
  type SessionFinalizationState,
} from '@core-domain';

import { ManifestFileSystem } from '../filesystem/manifest-file-system';
import { NotesFileSystemStorage } from '../filesystem/notes-file-system.storage';
import { type RevisionIntent, type RevisionStore } from '../filesystem/revision-store';
import { extractIndexCustomContent } from '../filesystem/site-index-templates';
import { type StagingManager } from '../filesystem/staging-manager';
import { BacklinksIndexer } from '../search/backlinks-indexer';
import { ContentSearchIndexer } from '../search/content-search-indexer';
import { writeFileAtomic } from '../utils/atomic-write.util';
import { type SessionFinalizerService } from './session-finalizer.service';
import {
  replaceAssetPathsInHtml,
  replaceAssetPathsInManifestPages,
} from './session-finalizer-asset-paths.util';
import { ValidateLinksService } from './validate-links.service';

/** Custom content of a folder index, read from the published site. */
interface PublishedIndexContent {
  folder: string;
  /** Note the content comes from: it stays while this note is published. */
  vaultPath: string;
  html: string;
}

export interface FinalizationJob {
  jobId: string;
  sessionId: string;
  status: 'pending' | 'processing' | 'completed' | 'failed';
  progress: number; // 0-100
  phase?: FinalizationPhase;
  phaseTimings?: Partial<Record<FinalizationPhase, number>>;
  contentRevision?: string;
  /** Publication key id of the session, read when the job runs. */
  apiClientId?: string;
  createdAt: Date;
  startedAt?: Date;
  completedAt?: Date;
  error?: string;
  result?: SessionFinalizationResult;
}

export interface FinalizationJobHistoryEntry {
  jobId: string;
  sessionId: string;
  status: FinalizationJob['status'];
  progress: number;
  phase?: FinalizationPhase;
  phaseTimings?: Partial<Record<FinalizationPhase, number>>;
  contentRevision?: string;
  apiClientId?: string;
  createdAt: string;
  startedAt?: string;
  completedAt?: string;
  error?: string;
  result?: FinalizationJob['result'];
}

export type FinalizationJobListener = (job: FinalizationJob) => void;

/** Total runs of a finalization (the first one included) after which a restart stops resuming it. */
const MAX_FINALIZATION_ATTEMPTS = 3;

/** Broken links named in a result; their count is always complete. */
const MAX_REPORTED_BROKEN_LINKS = 200;

/** Recorded for a session finished by an older version, which left no finalization record. */
const LEGACY_FINALIZATION_ERROR =
  'This session was finished by an earlier server version that left no finalization record; publish again.';

export class SessionFinalizationJobService {
  private jobs: Map<string, FinalizationJob> = new Map();
  private processingQueue: string[] = [];
  private activeJobs = 0;
  private maxConcurrentJobs: number;
  private completionCallbacks: Array<() => Promise<void>> = [];
  private readonly historyFilePath: string;
  private readonly listenersByJobId = new Map<string, Set<FinalizationJobListener>>();
  /** Size past which the history is rewritten with its most recent lines; 0 disables. */
  private readonly historyMaxBytes: number;
  private historyWrites: Promise<void> = Promise.resolve();

  private readonly maxDeleteRatio: number;
  private readonly backlinksMaxPerPage: number;
  /** Set when the publication is built in revisions. */
  private readonly revisions?: RevisionStore;
  /** The same store, enabled or not: it holds the publication lock and the intents. */
  private readonly intentStore?: RevisionStore;

  constructor(
    private readonly sessionFinalizer: SessionFinalizerService,
    private readonly stagingManager: StagingManager,
    private readonly sessionRepository: SessionRepository,
    private readonly logger?: LoggerPort,
    maxConcurrentJobs?: number,
    options?: {
      historyMaxBytes?: number;
      maxDeleteRatio?: number;
      backlinksMaxPerPage?: number;
      revisions?: RevisionStore;
    }
  ) {
    this.revisions = options?.revisions?.enabled ? options.revisions : undefined;
    this.intentStore = options?.revisions;
    this.maxConcurrentJobs = maxConcurrentJobs ?? 5;
    this.historyMaxBytes = options?.historyMaxBytes ?? 0;
    this.maxDeleteRatio = options?.maxDeleteRatio ?? 0;
    this.backlinksMaxPerPage = options?.backlinksMaxPerPage ?? 100;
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
  async queueFinalization(sessionId: string, existingJobId?: string): Promise<string> {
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
   * The rebuild starts again from the stored raw notes. Finished sessions without any
   * finalization record are then marked as failed, not replayed, and not counted in the result.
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
          await this.persistFinalization(session.id, jobId, 'failed', {
            error: `Finalization abandoned after ${attempts} interrupted runs`,
          });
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
    await this.failFinishedWithoutFinalization();
    return resumed;
  }

  /**
   * A session finished by an older version has no finalization record, so nothing tells whether
   * its promotion ran. It is never replayed (a second promotion could undo a later one): it is
   * recorded as failed and the plugin publishes again. Never throws.
   */
  private async failFinishedWithoutFinalization(): Promise<void> {
    let sessions: Session[];
    try {
      sessions = (await this.sessionRepository.listFinishedWithoutFinalization?.()) ?? [];
    } catch (error) {
      this.logger?.error('[JOB] Could not list the finished sessions without finalization', {
        error: error instanceof Error ? error.message : String(error),
      });
      return;
    }
    for (const { id: sessionId } of sessions) {
      try {
        // Read again: a finish handled since the listing may have recorded a finalization.
        const session = await this.sessionRepository.findById(sessionId);
        if (!session || session.status !== 'finished' || session.finalization) {
          continue;
        }
        this.logger?.warn('[JOB] Finished session without finalization record marked as failed', {
          sessionId,
        });
        await this.sessionRepository.save({
          ...session,
          finalization: {
            jobId: randomUUID(),
            state: 'failed',
            updatedAt: new Date().toISOString(),
            error: LEGACY_FINALIZATION_ERROR,
          },
        });
      } catch (error) {
        this.logger?.warn('[JOB] Could not mark a finished session without finalization', {
          sessionId,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }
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
        .slice(0, limit)
        .map((line) => JSON.parse(line) as FinalizationJobHistoryEntry);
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
    // A replay of an interrupted promotion keeps the revision it was writing. Read even with
    // revisions disabled since: the intent says whether that publication may run again.
    let revisionIntent: RevisionIntent | null = null;
    let intentError: unknown;
    try {
      revisionIntent = this.intentStore?.readIntent(job.sessionId) ?? null;
    } catch (error) {
      // Reported below: thrown here, the job would stay pending and block every rollback.
      intentError = error;
    }
    // Already served, or rolled back since: the replay must not publish it again.
    const settled = revisionIntent !== null && revisionIntent.status !== 'pending';
    const contentRevision =
      revisionIntent?.targetRevision ??
      (await this.stagingManager.readPromotionIntent(job.sessionId))?.targetRevision ??
      randomUUID();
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

    // Problems that do not undo the publication: reported in `result.warnings`.
    const warnings: string[] = [];
    let releaseRevisions: (() => void) | undefined;

    try {
      if (intentError) throw intentError;

      // STEP 0: Load session metadata and current staging routes.
      const session = await this.sessionRepository.findById(job.sessionId);
      job.apiClientId = session?.apiClientId;

      if (settled) {
        if (revisionIntent?.status === 'cancelled') {
          throw new Error('Publication cancelled by a rollback: publish again');
        }
        await this.completeSettledReplay(job, contentRevision, session);
        return;
      }

      const pipelineSignature = session?.pipelineSignature;

      // STEP 0.5: Validate upload completeness (non-blocking, reported as a warning)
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
          warnings.push(
            `Upload incomplete: ${notesProcessed}/${notesPlanned} notes and ` +
              `${assetsProcessed}/${assetsPlanned} assets received`
          );
        }
      }

      // STEP 1: Rebuild from stored notes (heaviest operation)
      const brokenLinks: BrokenLink[] = [];
      let brokenLinkCount = 0;
      const customIndexesHtml = await this.sessionFinalizer.rebuildFromStored(
        job.sessionId,
        transitionToPhase,
        (link) => {
          brokenLinkCount += 1;
          if (brokenLinks.length < MAX_REPORTED_BROKEN_LINKS) brokenLinks.push(link);
        }
      );

      // From the read of the current revision to the switch, one publication at a time.
      releaseRevisions = await this.intentStore?.acquire();

      // The vault paths sent with the finish decide which production pages stay. The staging
      // manifest only holds the notes of this session: it is a fallback for older plugins,
      // and a partial publication would drop the other pages.
      let allCollectedRoutes: string[] | undefined;
      if (session?.vaultPaths) {
        allCollectedRoutes = await this.loadKeptRoutes(job.sessionId, session.vaultPaths);
      } else {
        this.logger?.warn(
          '[JOB] Session has no vault paths (older plugin); falling back on the staging pages',
          { sessionId: job.sessionId }
        );
        allCollectedRoutes = await this.loadStagingRoutes(job.sessionId);
      }

      // Read before the promotion: the staging copy overwrites the folder indexes.
      const publishedIndexContents = await this.resolvePublishedIndexContents(
        job.sessionId,
        customIndexesHtml
      );

      // STEP 2: Promote staging to production (with deleted page detection and pipelineSignature injection)
      transitionToPhase('promoting_content');
      this.revisions?.writeIntent(job.sessionId, {
        targetRevision: contentRevision,
        status: 'pending',
      });
      const target = await this.revisions?.prepare(contentRevision);
      // Read before the promotion moves the staging: these pages already carry the new asset names.
      const renderedRoutes = await this.stagedRoutes(job.sessionId);

      const promotionStats = await this.stagingManager.promoteSession(
        job.sessionId,
        allCollectedRoutes,
        pipelineSignature,
        session?.locale,
        contentRevision,
        // The staging stays until `completed` is recorded: a replay needs its assets.
        // A stale base fails the job with a "publish again" message, nothing promoted.
        {
          keepStaging: true,
          target,
          allowEmptyStaging: session?.vaultPaths !== undefined && session.notesProcessed === 0,
          refuseEmptyStaging:
            session?.notesProcessed === 0 && !session.vaultPaths && session.assetsProcessed
              ? true
              : undefined,
          baseRevision: session?.baseRevision,
          unchangedAssetHashes: session?.unchangedAssetHashes,
          deletionGuard: {
            maxRatio: this.maxDeleteRatio,
            emptyVault: session?.vaultPaths?.length === 0,
            allowed: session?.allowMassDelete === true,
          },
        }
      );

      // STEP 2.5: Rebuild HTML indexes from PRODUCTION manifest (after merge)
      // CRITICAL: rebuildFromStored writes indexes to staging using only the
      // current session's pages. After promoteSession merges staging + production
      // manifests, we must regenerate indexes so they reflect ALL pages.
      transitionToPhase('rebuilding_indexes');
      const builtRoot = target?.contentRoot ?? this.stagingManager.publishedContentRoot;
      await this.rebuildProductionHtmlIndexes(
        builtRoot,
        customIndexesHtml,
        publishedIndexContents,
        session?.assetPathMappings ?? {},
        renderedRoutes
      );

      // STEP 3: Rebuild search index from PRODUCTION manifest (after merge)
      // CRITICAL: This must happen AFTER promoteSession to include all pages
      // (staging pages + unchanged production pages from deduplication)
      await this.rebuildProductionSearchIndex(builtRoot, contentRevision, job.sessionId);
      await this.rebuildProductionBacklinks(builtRoot, contentRevision, warnings);

      // STEP 4: Validate production (a page missing on disk fails the job, other gaps warn)
      transitionToPhase('validating_links');
      await this.validatePostPromotion(builtRoot, contentRevision, warnings);
      if (this.revisions) {
        await this.revisions.publish(contentRevision);
        try {
          this.revisions.writeIntent(job.sessionId, {
            targetRevision: contentRevision,
            status: 'switched',
          });
        } catch (error) {
          // Already served: the next startup settles the intent from the pointer.
          this.logger?.warn('[JOB] Could not record the switch', {
            jobId: job.jobId,
            error: error instanceof Error ? error.message : String(error),
          });
        }
      }
      // Trigger completion callbacks before exposing the job as completed so
      // queue stats only count fully finalized publications.
      transitionToPhase('completing_publication');
      await this.triggerCompletionCallbacks(warnings);
      await this.checkContentVersion(contentRevision, warnings);
      // Held until here: another switch would read as a content version mismatch.
      releaseRevisions?.();
      releaseRevisions = undefined;
      flushActivePhaseTiming();

      const completedAt = new Date();
      const result: FinalizationJob['result'] = {
        notesProcessed: session?.notesProcessed ?? 0,
        assetsProcessed: session?.assetsProcessed ?? 0,
        promotionStats,
        contentRevision,
        finalizationTimings: { ...(job.phaseTimings ?? {}) },
        ...(warnings.length > 0 ? { warnings } : {}),
        ...(brokenLinkCount > 0
          ? { brokenLinks: { count: brokenLinkCount, items: brokenLinks } }
          : {}),
      };

      await this.recordCompleted(job, result, completedAt);

      const totalDuration = Date.now() - startTime;
      this.logger?.info('[JOB] Finalization job completed', {
        jobId: job.jobId,
        sessionId: job.sessionId,
        contentRevision,
        durationMs: totalDuration,
        phaseTimings: job.phaseTimings,
        activeJobs: this.activeJobs,
        warnings: warnings.length,
      });
    } catch (error) {
      // Set by recordCompleted(): the cast undoes the narrowing made before the call.
      if ((job.status as FinalizationJob['status']) === 'completed') {
        // The publication is done and recorded: a late error must not turn it into a failure.
        this.logger?.error('[JOB] Error after the finalization completed', {
          jobId: job.jobId,
          sessionId: job.sessionId,
          error: error instanceof Error ? error.message : String(error),
        });
        return;
      }
      if (this.revisions && this.revisions.currentRevision() !== contentRevision && !settled) {
        await this.revisions.discard(contentRevision).catch((discardError: unknown) => {
          this.logger?.warn('[JOB] Could not discard the unpublished revision', {
            contentRevision,
            error: discardError,
          });
        });
      }
      flushActivePhaseTiming();
      const failureMessage = error instanceof Error ? error.message : 'Unknown error';
      const failedAt = new Date();
      // Same rule as for completed: disk first, then the job fields and the listeners.
      await this.persistFinalization(job.sessionId, job.jobId, 'failed', {
        error: failureMessage,
      });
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
    } finally {
      releaseRevisions?.();
    }
  }

  /** The revision of this session is already served: only the job state is left to record. */
  private async completeSettledReplay(
    job: FinalizationJob,
    contentRevision: string,
    session: Awaited<ReturnType<SessionRepository['findById']>>
  ) {
    await this.triggerCompletionCallbacks([]);
    const result: FinalizationJob['result'] = {
      notesProcessed: session?.notesProcessed ?? 0,
      assetsProcessed: session?.assetsProcessed ?? 0,
      contentRevision,
    };
    await this.recordCompleted(job, result, new Date());
  }

  /**
   * Records the state before telling anyone: a client that reacts to the notification (a retried
   * finish, a status read) must find the same state on disk. The terminal fields of the job
   * become visible together with its status, in one synchronous block.
   */
  private async recordCompleted(
    job: FinalizationJob,
    result: FinalizationJob['result'],
    completedAt: Date
  ): Promise<void> {
    const recorded = await this.persistFinalization(job.sessionId, job.jobId, 'completed', {
      result,
    });
    job.progress = FINALIZATION_PHASE_PROGRESS.completed;
    job.phase = 'completed';
    job.result = result;
    job.completedAt = completedAt;
    job.status = 'completed';
    this.notifyListeners(job);
    if (recorded) {
      // Only now is nothing left to replay: the raw notes and the staging can go.
      await this.releaseSessionResources(job.sessionId);
    } else {
      this.logger?.warn('[JOB] Completed state not recorded, raw notes and staging kept', {
        jobId: job.jobId,
        sessionId: job.sessionId,
      });
    }
    await this.appendHistory(job);
  }

  /**
   * Records the job state in the session file. Never throws: the job itself must go on.
   * Returns false only when the write failed; a session that no longer exists has nothing to
   * resume, so there is nothing to record and nothing to protect either.
   * The record is rebuilt at each call: `result` is kept with `completed` only, `error` with
   * `failed` only, so a stale outcome never survives a later state.
   */
  private async persistFinalization(
    sessionId: string,
    jobId: string,
    state: SessionFinalizationState,
    outcome: { result?: SessionFinalizationResult; error?: string } = {}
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
          ...(state === 'completed' && outcome.result ? { result: outcome.result } : {}),
          ...(state === 'failed' && outcome.error !== undefined ? { error: outcome.error } : {}),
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
   * Trigger all registered completion callbacks (content version, cache invalidation).
   * The content is already promoted: a failing callback becomes a warning, not a failure.
   */
  private async triggerCompletionCallbacks(warnings: string[]): Promise<void> {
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
        const message = error instanceof Error ? error.message : String(error);
        this.logger?.error('[JOB] Error in completion callback', { error: message });
        warnings.push(`Completion step failed (content version, cache invalidation): ${message}`);
      }
    }
  }

  /**
   * The content version (PWA cache invalidation) must carry the published revision once the
   * callbacks ran; its update falls back silently on error. No version file yet: nothing to check.
   */
  private async checkContentVersion(contentRevision: string, warnings: string[]): Promise<void> {
    let stored: string | undefined;
    try {
      const raw = await fs.readFile(
        path.join(this.stagingManager.publishedContentRoot, '_content-version.json'),
        'utf8'
      );
      stored = (JSON.parse(raw) as { contentRevision?: string }).contentRevision;
    } catch (error) {
      if ((error as { code?: string } | undefined)?.code === 'ENOENT') return;
    }
    if (stored !== contentRevision) {
      this.logger?.warn('[JOB] Content version does not carry the published revision', {
        contentRevision,
        contentVersionRevision: stored,
      });
      warnings.push(
        `The content version (${stored ?? 'unreadable'}) is not the published revision; ` +
          'browsers may keep cached pages'
      );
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
      this.intentStore?.removeIntent(sessionId);
    } catch (error) {
      this.logger?.warn('[JOB] Could not release the staging', {
        sessionId,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  /**
   * The history is a trace of the job, never a step that can make it fail. Never throws.
   * Writes are chained synchronously, so they hit the file in call order, one at a time.
   */
  private appendHistory(job: FinalizationJob): Promise<void> {
    const warn = (error: unknown) => {
      this.logger?.warn('[JOB] Could not write the finalization history', {
        jobId: job.jobId,
        sessionId: job.sessionId,
        error: error instanceof Error ? error.message : String(error),
      });
    };
    let line: string;
    try {
      line = `${JSON.stringify(this.toHistoryEntry(job))}\n`;
    } catch (error) {
      warn(error);
      return Promise.resolve();
    }
    this.historyWrites = this.historyWrites.then(() => this.writeHistoryEntry(line)).catch(warn);
    return this.historyWrites;
  }

  /**
   * Appends one line. With a bound, a torn last line is dropped first and, past the bound, only
   * the most recent complete lines are kept.
   */
  private async writeHistoryEntry(line: string): Promise<void> {
    await fs.mkdir(path.dirname(this.historyFilePath), { recursive: true });

    const maxBytes = this.historyMaxBytes;
    if (maxBytes > 0) {
      // The bound keeps the file small enough to be read whole on each write.
      const raw = await this.readHistoryFile();
      const lineBytes = Buffer.byteLength(line, 'utf8');
      const overBound = Buffer.byteLength(raw, 'utf8') + lineBytes > maxBytes;
      const torn = raw !== '' && !raw.endsWith('\n');
      if (overBound || torn) {
        const budget = overBound ? Math.min(maxBytes / 2, maxBytes - lineBytes) : Infinity;
        // The last segment is empty or a torn line without its newline: never kept.
        const complete = raw.split('\n').slice(0, -1);
        const kept: string[] = [];
        let keptBytes = 0;
        for (let index = complete.length - 1; index >= 0; index--) {
          const bytes = Buffer.byteLength(complete[index], 'utf8') + 1;
          if (keptBytes + bytes > budget) break;
          kept.unshift(complete[index]);
          keptBytes += bytes;
        }
        await writeFileAtomic(this.historyFilePath, kept.map((entry) => `${entry}\n`).join(''));
      }
    }

    await fs.appendFile(this.historyFilePath, line, 'utf8');
  }

  private async readHistoryFile(): Promise<string> {
    try {
      return await fs.readFile(this.historyFilePath, 'utf8');
    } catch (error) {
      if ((error as { code?: string } | undefined)?.code === 'ENOENT') return '';
      throw error;
    }
  }

  private toHistoryEntry(job: FinalizationJob): FinalizationJobHistoryEntry {
    return {
      jobId: job.jobId,
      sessionId: job.sessionId,
      status: job.status,
      progress: job.progress,
      phase: job.phase,
      phaseTimings: job.phaseTimings,
      contentRevision: job.contentRevision,
      apiClientId: job.apiClientId,
      createdAt: job.createdAt.toISOString(),
      startedAt: job.startedAt?.toISOString(),
      completedAt: job.completedAt?.toISOString(),
      error: job.error,
      result: job.result,
    };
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
  private async rebuildProductionSearchIndex(
    contentRoot: string,
    contentRevision?: string,
    sessionId?: string
  ): Promise<void> {
    const manifestStorage = new ManifestFileSystem(contentRoot, this.logger);
    const manifest = await manifestStorage.load();

    if (!manifest) {
      this.logger?.warn('[JOB] No production manifest found; skipping search index rebuild');
      return;
    }

    // Only the pages written by this session are extracted again; the others keep their entry.
    const changedRoutes = sessionId ? await this.loadStagingChangedRoutes(sessionId) : undefined;
    const indexer = new ContentSearchIndexer(contentRoot, this.logger);
    await indexer.build(manifest, contentRevision, { changedRoutes });
    this.logger?.info('[JOB] Production search index rebuilt', {
      pageCount: manifest.pages.length,
      contentRevision,
    });
  }

  /** Backlinks are a reading aid: a failure is reported, the publication stays. */
  private async rebuildProductionBacklinks(
    contentRoot: string,
    contentRevision: string,
    warnings: string[]
  ): Promise<void> {
    try {
      const manifest = await new ManifestFileSystem(contentRoot, this.logger).load();
      if (!manifest) return;
      const unread = await new BacklinksIndexer(contentRoot, this.logger).build(
        manifest,
        this.backlinksMaxPerPage,
        contentRevision
      );
      if (unread > 0) {
        warnings.push(`Backlinks are incomplete: ${unread} page(s) could not be read`);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      warnings.push(`Backlinks were not updated: ${message}`);
      this.logger?.warn('[JOB] Failed to build backlinks', { error: message });
    }
  }

  private async stagedRoutes(sessionId: string): Promise<Set<string>> {
    const staging = new ManifestFileSystem(
      this.stagingManager.contentStagingPath(sessionId),
      this.logger
    );
    const manifest = await staging.load();
    return new Set((manifest?.pages ?? []).map((page) => page.route));
  }

  /**
   * Rebuild HTML index files (root + folder indexes) from the PRODUCTION manifest.
   * Called after promoteSession() so indexes reflect all pages (staging + production merged).
   */
  private async rebuildProductionHtmlIndexes(
    contentRoot: string,
    customIndexesHtml: Map<string, string> | undefined,
    publishedIndexContents: PublishedIndexContent[],
    assetPathMappings: Record<string, string>,
    renderedRoutes: ReadonlySet<string>
  ): Promise<void> {
    const manifestStorage = new ManifestFileSystem(contentRoot, this.logger);
    const manifest = await manifestStorage.load();

    if (!manifest) {
      this.logger?.warn('[JOB] No production manifest found; skipping HTML index rebuild');
      return;
    }

    // The pages kept from production still name the former file in their manifest entry. A rename
    // is applied once to a page, or two files that trade their names would be swapped back.
    const renamed = Object.keys(assetPathMappings).length > 0;
    const keptPages = manifest.pages.filter((page) => !renderedRoutes.has(page.route));
    if (
      renamed &&
      replaceAssetPathsInManifestPages(
        { ...manifest, pages: keptPages },
        assetPathMappings,
        this.logger
      ).modified
    ) {
      await manifestStorage.save(manifest);
    }

    const contents = new Map(customIndexesHtml);
    const publishedNotes = new Set(manifest.pages.map((page) => page.vaultPath));
    for (const { folder, vaultPath, html } of publishedIndexContents) {
      if (!publishedNotes.has(vaultPath)) continue;
      contents.set(
        folder,
        renamed ? replaceAssetPathsInHtml(html, assetPathMappings, this.logger) : html
      );
    }
    // This text is written after the link validation of the session: a page that it links to may
    // have left the site, or come back.
    const linkValidator = new ValidateLinksService(this.logger);
    for (const [folder, html] of contents) {
      const route = folder === '/' ? '/index' : `${folder}/index`;
      contents.set(folder, linkValidator.validateFragment(html, manifest, route));
    }

    await manifestStorage.rebuildIndex(manifest, contents);
    this.logger?.info('[JOB] Production HTML indexes rebuilt', {
      pageCount: manifest.pages.length,
    });
  }

  /**
   * The reused index contents, recorded in the session before the promotion: it overwrites the
   * published indexes, so a replay could not read them again.
   */
  private async resolvePublishedIndexContents(
    sessionId: string,
    sentContents: Map<string, string> | undefined
  ): Promise<PublishedIndexContent[]> {
    const session = await this.sessionRepository.findById(sessionId);
    if (!session) return [];
    if (session.reusedIndexContents) return session.reusedIndexContents;

    const contents = await this.loadPublishedIndexContents(
      session.customIndexConfigs ?? [],
      sentContents
    );
    if (contents.length > 0) {
      await this.sessionRepository.save({ ...session, reusedIndexContents: contents });
    }
    return contents;
  }

  /**
   * Custom content of the published indexes whose note this session did not send: the plugin skips
   * an unchanged note, so the content only exists in the index that production holds.
   */
  private async loadPublishedIndexContents(
    configs: CustomIndexConfig[],
    sentContents: Map<string, string> | undefined
  ): Promise<PublishedIndexContent[]> {
    const contents: PublishedIndexContent[] = [];
    if (configs.length === 0) return contents;
    const production = await new ManifestFileSystem(
      this.stagingManager.publishedContentRoot,
      this.logger
    ).load();
    for (const config of configs) {
      const folder = config.folderPath || '/';
      if (sentContents?.has(folder)) continue;

      // Only reuse the content that this very note produced: the setting may name another one now.
      const fromSameNote = production?.pages.some(
        (page) =>
          page.isCustomIndex &&
          page.vaultPath === config.indexFilePath &&
          page.route === `${config.folderPath}/index`
      );
      if (!fromSameNote) continue;

      const indexPath = path.join(
        this.stagingManager.publishedContentRoot,
        ...folder.split('/').filter(Boolean),
        'index.html'
      );
      const published = await fs.readFile(indexPath, 'utf8').catch(() => null);
      const html = published === null ? null : extractIndexCustomContent(published, folder);
      if (html) contents.push({ folder, vaultPath: config.indexFilePath, html });
    }
    return contents;
  }

  private async loadStagingPages(sessionId: string): Promise<ManifestPage[]> {
    const stagingManifest = await new ManifestFileSystem(
      this.stagingManager.contentStagingPath(sessionId),
      this.logger
    ).load();
    return stagingManifest?.pages ?? [];
  }

  /** Routes of the pages of the session, or undefined when its staging manifest is missing. */
  private async loadStagingChangedRoutes(sessionId: string): Promise<Set<string> | undefined> {
    const stagingManifest = await new ManifestFileSystem(
      this.stagingManager.contentStagingPath(sessionId),
      this.logger
    ).load();
    return stagingManifest ? new Set(stagingManifest.pages.map((page) => page.route)) : undefined;
  }

  private async loadStagingRoutes(sessionId: string): Promise<string[] | undefined> {
    const routes = (await this.loadStagingPages(sessionId))
      .map((page) => page.route)
      .filter(Boolean);
    return routes.length > 0 ? routes : undefined;
  }

  /**
   * Translates the vault paths sent by the plugin into the routes that the promotion keeps:
   * - every staging route;
   * - the production pages without vault path (published before it was recorded, so kept);
   * - the production pages whose vault path is still in the vault and was not sent in this
   *   session. A note sent in this session keeps only its staging route, so its old production
   *   route is dropped when the route changed (renamed folder, slug no longer deduplicated).
   * Production pages whose vault path is no longer in the vault are dropped.
   * Vault paths are compared as stored by the upload, without normalization.
   */
  private async loadKeptRoutes(sessionId: string, vaultPaths: string[]): Promise<string[]> {
    const inVault = new Set(vaultPaths);
    const stagingPages = await this.loadStagingPages(sessionId);
    const sent = new Set(stagingPages.map((page) => page.vaultPath).filter(Boolean));
    const production = await new ManifestFileSystem(
      this.stagingManager.publishedContentRoot,
      this.logger
    ).load();
    const productionRoutes = (production?.pages ?? [])
      .filter(
        (page) => !page.vaultPath || (inVault.has(page.vaultPath) && !sent.has(page.vaultPath))
      )
      .map((page) => page.route);
    const stagingRoutes = stagingPages.map((page) => page.route);
    return [...new Set([...stagingRoutes, ...productionRoutes])].filter(Boolean).sort();
  }

  /**
   * Validates production after the promotion. A manifest page without HTML on disk is not served:
   * the job fails. A manifest or search index on another revision, or an index that does not
   * hold the manifest routes, only degrades the site: each gap becomes a warning.
   */
  private async validatePostPromotion(
    contentRoot: string,
    contentRevision: string,
    warnings: string[]
  ): Promise<void> {
    const warn = (message: string) => {
      this.logger?.warn(`[JOB] Post-promotion validation: ${message}`);
      warnings.push(message);
    };

    const manifest = await new ManifestFileSystem(contentRoot, this.logger).load();
    if (!manifest) {
      warn('no production manifest found, production not validated');
      return;
    }
    if (manifest.contentRevision !== contentRevision) {
      warn(`production manifest is on revision ${manifest.contentRevision ?? 'none'}`);
    }

    // Existence only, through the same path mapping as the SSR reader: a page is not read whole.
    const notes = new NotesFileSystemStorage(contentRoot);
    const missingOnDisk: string[] = [];
    for (const { route } of manifest.pages) {
      // A route without segment has no file name to check.
      if (route.split('/').some(Boolean) && !(await notes.exists(route))) {
        missingOnDisk.push(route);
      }
    }
    if (missingOnDisk.length > 0) {
      throw new Error(
        `${missingOnDisk.length} published page(s) missing on disk: ${missingOnDisk.slice(0, 10).join(', ')}`
      );
    }

    let searchIndex: ContentSearchIndex;
    try {
      const raw = await fs.readFile(path.join(contentRoot, '_search-index.json'), 'utf8');
      searchIndex = JSON.parse(raw) as ContentSearchIndex;
    } catch (error) {
      warn(`search index unreadable (${error instanceof Error ? error.message : String(error)})`);
      return;
    }
    if (searchIndex.contentRevision !== contentRevision) {
      warn(`search index is on revision ${searchIndex.contentRevision ?? 'none'}`);
    }
    const indexed = new Set(searchIndex.entries.map((entry) => entry.route));
    const manifestRoutes = new Set(manifest.pages.map((p) => p.route));
    const notIndexed = [...manifestRoutes].filter((route) => !indexed.has(route));
    const notPublished = [...indexed].filter((route) => !manifestRoutes.has(route));
    if (notIndexed.length > 0) {
      warn(
        `search index misses ${notIndexed.length} page(s): ${notIndexed.slice(0, 10).join(', ')}`
      );
    }
    if (notPublished.length > 0) {
      warn(
        `search index holds ${notPublished.length} unpublished route(s): ` +
          notPublished.slice(0, 10).join(', ')
      );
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
