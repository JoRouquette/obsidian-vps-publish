import {
  type AbortSessionHandler,
  type CreateSessionCommand,
  type CreateSessionHandler,
  type FinishSessionHandler,
  previewPublication,
  type SessionNotesStoragePort,
  type SessionRepository,
  type UploadAssetsCommand,
  type UploadAssetsHandler,
  type UploadNotesCommand,
  type UploadNotesHandler,
} from '@core-application';
import {
  FINALIZATION_PHASE_PROGRESS,
  type LoggerPort,
  type SessionFinalization,
} from '@core-domain';
import {
  API_PROTOCOL_VERSION,
  MIN_CLIENT_PROTOCOL_VERSION,
  SessionInvalidError,
  SessionNotesStorageError,
  SessionNotFoundError,
} from '@core-domain';
import { type Request, type Response, Router } from 'express';

import { EnvConfig } from '../../../config/env-config';
import { type StagingManager } from '../../../filesystem/staging-manager';
import { type CalloutRendererService } from '../../../markdown/callout-renderer.service';
import { KeyedMutex } from '../../../sessions/keyed-mutex';
import { type SessionFinalizationJobService } from '../../../sessions/session-finalization-job.service';
import { BYTES_LIMIT } from '../app';
import { isClientProtocolSupported, readClientProtocolVersion } from '../client-protocol';
import { CreateSessionBodyDto } from '../dto/create-session-body.dto';
import { FinishSessionBodyDto } from '../dto/finish-session-body.dto';
import { PreviewSessionBodyDto } from '../dto/preview-session-body.dto';
import { ApiAssetsBodyDto } from '../dto/upload-assets.dto';
import { UploadSessionNotesBodyDto } from '../dto/upload-session-notes-body.dto';
import { asyncRoute } from './async-route.util';
import { type FinalizationStreamAuth } from './finalization-events.controller';

export type SessionControllerDependencies = {
  createSessionHandler: CreateSessionHandler;
  finishSessionHandler: FinishSessionHandler;
  abortSessionHandler: AbortSessionHandler;
  notePublicationHandler: UploadNotesHandler;
  assetPublicationHandler: UploadAssetsHandler;
  stagingManager: StagingManager;
  calloutRenderer: CalloutRendererService;
  finalizationJobService: SessionFinalizationJobService;
  finalizationStreamAuth: FinalizationStreamAuth;
  sessionRepository: SessionRepository;
  finalizationRealtimeEnabled?: boolean;
  logger?: LoggerPort;
  /** Shared with the other session writers (retention purge); created here when absent. */
  sessionLocks?: KeyedMutex;
  /** Batches fully processed, by uploadId; absent, no batch is acknowledged. */
  uploadAcknowledgements?: UploadAcknowledgements;
  /** Notes received by a session, read by the preview; absent, there is no preview route. */
  sessionNotesStorage?: SessionNotesStoragePort;
};

/** Implemented by the session repository: a file apart per session, called under the lock. */
export type UploadAcknowledgements = {
  recordUpload(sessionId: string, uploadId: string): Promise<void>;
  listUploads(sessionId: string): Promise<string[]>;
};

export class SessionControllerBuilder {
  private readonly dependencies: Partial<SessionControllerDependencies> = {};

  withCreateSessionHandler(handler: CreateSessionHandler): this {
    this.dependencies.createSessionHandler = handler;
    return this;
  }

  withFinishSessionHandler(handler: FinishSessionHandler): this {
    this.dependencies.finishSessionHandler = handler;
    return this;
  }

  withAbortSessionHandler(handler: AbortSessionHandler): this {
    this.dependencies.abortSessionHandler = handler;
    return this;
  }

  withNotePublicationHandler(handler: UploadNotesHandler): this {
    this.dependencies.notePublicationHandler = handler;
    return this;
  }

  withAssetPublicationHandler(handler: UploadAssetsHandler): this {
    this.dependencies.assetPublicationHandler = handler;
    return this;
  }

  withStagingManager(stagingManager: StagingManager): this {
    this.dependencies.stagingManager = stagingManager;
    return this;
  }

  withCalloutRenderer(calloutRenderer: CalloutRendererService): this {
    this.dependencies.calloutRenderer = calloutRenderer;
    return this;
  }

  withFinalizationJobService(finalizationJobService: SessionFinalizationJobService): this {
    this.dependencies.finalizationJobService = finalizationJobService;
    return this;
  }

  withFinalizationStreamAuth(finalizationStreamAuth: FinalizationStreamAuth): this {
    this.dependencies.finalizationStreamAuth = finalizationStreamAuth;
    return this;
  }

  withSessionRepository(sessionRepository: SessionRepository): this {
    this.dependencies.sessionRepository = sessionRepository;
    return this;
  }

  withSessionNotesStorage(sessionNotesStorage: SessionNotesStoragePort): this {
    this.dependencies.sessionNotesStorage = sessionNotesStorage;
    return this;
  }

  withLogger(logger?: LoggerPort): this {
    this.dependencies.logger = logger;
    return this;
  }

  withUploadAcknowledgements(uploadAcknowledgements: UploadAcknowledgements): this {
    this.dependencies.uploadAcknowledgements = uploadAcknowledgements;
    return this;
  }

  withFinalizationRealtimeEnabled(finalizationRealtimeEnabled: boolean): this {
    this.dependencies.finalizationRealtimeEnabled = finalizationRealtimeEnabled;
    return this;
  }

  build(): Router {
    return createSessionController(ensureDependencies(this.dependencies));
  }
}

/** A session accepts notes and assets until it is finished or aborted. */
function acceptsUploads(session: { status?: string }): boolean {
  return session.status === 'pending' || session.status === 'active';
}

export function createSessionController({
  createSessionHandler,
  finishSessionHandler,
  abortSessionHandler,
  notePublicationHandler,
  assetPublicationHandler,
  stagingManager,
  calloutRenderer,
  finalizationJobService,
  finalizationStreamAuth,
  sessionRepository,
  finalizationRealtimeEnabled = true,
  logger,
  sessionLocks: injectedSessionLocks,
  uploadAcknowledgements,
  sessionNotesStorage,
}: SessionControllerDependencies): Router {
  const router = Router();

  // What the plugin needs to open the stream: where, and where to get its ticket. The signed
  // token of older plugins is added only under ADMIN_LEGACY_STREAM_TOKEN.
  const realtimeInfo = (sessionId: string, jobId: string) => {
    const session = encodeURIComponent(sessionId);
    return {
      transport: 'sse',
      streamUrl: `/events/session/${session}/finalization?jobId=${encodeURIComponent(jobId)}`,
      ticketUrl: `/api/session/${session}/finalization/ticket`,
      ...finalizationStreamAuth.legacyTokens?.createToken(sessionId, jobId),
    };
  };
  const log = logger?.child({ module: 'sessionController' });

  /**
   * Runs under the session lock once a batch is processed. The batch is done either way: a
   * failed acknowledgement only means the plugin resends the batch if it resumes the session.
   */
  const acknowledgeBatch = async (sessionId: string, res: Response, routeLogger?: LoggerPort) => {
    const uploadId: unknown = res.locals.uploadId;
    if (!uploadAcknowledgements || typeof uploadId !== 'string') return;
    try {
      await uploadAcknowledgements.recordUpload(sessionId, uploadId);
    } catch (error) {
      routeLogger?.warn('Processed batch could not be acknowledged', {
        uploadId,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  };
  const serverBytesLimit = parseBytesLimit(BYTES_LIMIT);
  // Finish, abort, notes uploads and assets uploads of one session never overlap: a finish
  // cannot slip between the state check of an upload and its write, nor start twice, and two
  // assets batches cannot overwrite each other's staging manifest entries. An assets upload
  // takes the lock twice in a row, never nested (the mutex is not reentrant): once for the
  // state check and the file upload, then once for the re-check and the save of the batch
  // activity and renamed assets mappings. The file upload (image optimisation included) holds the lock while it
  // runs, so the batches of one session are processed one after the other; other sessions
  // are not held back. The lock is in-process: a second API instance would bypass it, so the
  // API must run as a single instance. A long wait is logged, never cancelled.
  const sessionLocks =
    injectedSessionLocks ??
    new KeyedMutex({
      warnAfterMs: EnvConfig.sessionLockWaitWarnSeconds() * 1000,
      logger: log,
    });

  // Création de session
  router.post(
    '/session/start',
    asyncRoute(async (req: Request, res: Response) => {
      const routeLogger = log?.child({ route: '/session/start', method: 'POST' });

      // Checked before the body: an outdated plugin may send a body that no longer validates, and
      // must still be told to update. No session exists yet, so nothing is half published.
      const protocolVersion = readClientProtocolVersion(req.body);
      if (!isClientProtocolSupported(protocolVersion)) {
        routeLogger?.warn('Plugin protocol version no longer supported', {
          protocolVersion,
        });
        return res.status(426).json({
          status: 'incompatible_client',
          protocolVersion: API_PROTOCOL_VERSION,
          minClientProtocolVersion: MIN_CLIENT_PROTOCOL_VERSION,
        });
      }

      const parsed = CreateSessionBodyDto.safeParse(req.body);
      if (!parsed.success) {
        routeLogger?.warn('Invalid create session payload', { error: parsed.error });
        return res.status(400).json({ status: 'invalid_payload' });
      }

      // Ensure required fields are present for CreateSessionCommand
      const {
        notesPlanned,
        assetsPlanned,
        batchConfig,
        calloutStyles,
        customIndexConfigs,
        ignoreRules,
        ignoredTags,
        ignoredFrontmatterKeys,
        folderDisplayNames,
        pipelineSignature,
        locale,
        deduplicationEnabled,
      } = parsed.data;
      if (typeof notesPlanned !== 'number' || typeof assetsPlanned !== 'number') {
        routeLogger?.warn('Missing required fields for session creation', {
          notesPlanned,
          assetsPlanned,
        });
        return res.status(400).json({
          status: 'invalid_payload',
          message: 'notesPlanned and assetsPlanned are required',
        });
      }
      const command: CreateSessionCommand = {
        notesPlanned: notesPlanned,
        assetsPlanned: assetsPlanned,
        batchConfig: {
          maxBytesPerRequest: batchConfig.maxBytesPerRequest,
        },
        customIndexConfigs,
        ignoreRules,
        ignoredTags,
        ignoredFrontmatterKeys,
        folderDisplayNames,
        pipelineSignature,
        locale,
        deduplicationEnabled,
        apiClientId:
          typeof res.locals.apiClientId === 'string' ? res.locals.apiClientId : undefined,
      };

      try {
        if (calloutStyles?.length) {
          calloutRenderer.extendFromStyles(calloutStyles);
          routeLogger?.debug('Custom callout styles registered', {
            count: calloutStyles.length,
          });
        }

        const result = await createSessionHandler.handle(command);
        routeLogger?.debug('Session created', { sessionId: result.sessionId });
        const effectiveMaxBytesPerRequest = Math.min(
          batchConfig.maxBytesPerRequest,
          serverBytesLimit
        );

        return res.status(201).json({
          sessionId: result.sessionId,
          success: result.success,
          protocolVersion: API_PROTOCOL_VERSION,
          maxBytesPerRequest: effectiveMaxBytesPerRequest,
          existingAssetHashes: result.existingAssetHashes ?? [],
          existingSourceHashes: result.existingSourceHashes ?? [],
          existingSourceNoteHashesByVaultPath: result.existingSourceNoteHashesByVaultPath ?? {},
          pipelineChanged: result.pipelineChanged,
          deduplicationEnabled: result.deduplicationEnabled ?? true,
        });
      } catch (err) {
        routeLogger?.error('Error while creating session', {
          error: err instanceof Error ? err : new Error(String(err)),
        });
        return res.status(500).json({ status: 'error' });
      }
    })
  );

  // Upload des notes pour une session
  router.post(
    '/session/:sessionId/notes/upload',
    asyncRoute(async (req: Request, res: Response) => {
      const routeLogger = log?.child({
        route: '/session/:sessionId/notes/upload',
        method: 'POST',
        sessionId: req.params.sessionId,
      });

      const parsed = UploadSessionNotesBodyDto.safeParse(req.body);
      if (!parsed.success) {
        routeLogger?.warn('Invalid notes upload payload', { error: parsed.error });
        return res.status(400).json({ status: 'invalid_payload' });
      }

      try {
        // Fetch session to get folderDisplayNames (only for first batch)
        const session = await sessionRepository.findById(req.params.sessionId);

        const command: UploadNotesCommand = {
          sessionId: req.params.sessionId,
          notes: parsed.data.notes,
          cleanupRules: parsed.data.cleanupRules,
          folderDisplayNames: session?.folderDisplayNames, // Pass displayNames from session
        };
        routeLogger?.debug('Publishing notes batch', {
          sessionId: command.sessionId,
          count: command.notes.length,
        });

        const result = await sessionLocks.run(req.params.sessionId, async () => {
          const published = await notePublicationHandler.handle(command);
          // An accepted batch is activity: it pushes back the abandon purge of the session.
          const fresh = await sessionRepository.findById(req.params.sessionId);
          if (fresh && acceptsUploads(fresh)) {
            await sessionRepository.save({ ...fresh, updatedAt: new Date() });
          }
          await acknowledgeBatch(req.params.sessionId, res, routeLogger);
          return published;
        });

        routeLogger?.debug('Notes published for session', {
          sessionId: result.sessionId,
          published: result.published,
          errorsCount: result.errors?.length,
        });

        return res.status(200).json({
          sessionId: result.sessionId,
          publishedCount: result.published,
          errors: result.errors ?? [],
        });
      } catch (err) {
        if (err instanceof SessionNotFoundError) {
          routeLogger?.warn('Session not found', { error: err.message });
          return res.status(404).json({ status: 'session_not_found' });
        }

        if (err instanceof SessionInvalidError) {
          routeLogger?.warn('Invalid session state for notes upload', { error: err.message });
          return res.status(409).json({ status: 'invalid_session_state' });
        }

        routeLogger?.error('Error while publishing notes', {
          error: err instanceof Error ? err : new Error(String(err)),
        });
        if (err instanceof SessionNotesStorageError) {
          return err.diskFull
            ? res.status(507).json({ status: 'insufficient_storage' })
            : res.status(500).json({ status: 'notes_storage_failed' });
        }
        return res.status(500).json({ status: 'error' });
      }
    })
  );

  // Upload des assets pour une session
  router.post(
    '/session/:sessionId/assets/upload',
    asyncRoute(async (req: Request, res: Response) => {
      const routeLogger = log?.child({
        route: '/session/:sessionId/assets/upload',
        method: 'POST',
        sessionId: req.params.sessionId,
      });

      const parsed = ApiAssetsBodyDto.safeParse(req.body);
      if (!parsed.success) {
        routeLogger?.warn('Invalid assets upload payload', { error: parsed.error });
        return res.status(400).json({ status: 'invalid_payload' });
      }

      try {
        // The state check runs under the lock with the upload: an upload queued behind a finish
        // or an abort sees the closed session and is refused, instead of writing into it.
        const result = await sessionLocks.run(req.params.sessionId, async () => {
          const session = await sessionRepository.findById(req.params.sessionId);
          if (!session) {
            throw new SessionNotFoundError(req.params.sessionId);
          }
          if (!acceptsUploads(session)) {
            throw new SessionInvalidError('Session does not accept assets', req.params.sessionId);
          }

          const command: UploadAssetsCommand = {
            sessionId: req.params.sessionId,
            assets: parsed.data.assets,
            skippedImages: parsed.data.skippedImages,
            deduplicationEnabled: session.deduplicationEnabled !== false,
          };

          routeLogger?.debug('Publishing assets batch', {
            sessionId: req.params.sessionId,
            count: parsed.data.assets.length,
            skippedImages: parsed.data.skippedImages?.length ?? 0,
          });

          return assetPublicationHandler.handle(command);
        });

        routeLogger?.debug('Asset publication result', {
          sessionId: result.sessionId,
          published: result.published,
          skipped: result.skipped,
          hasRenamedAssets: !!result.renamedAssets,
          renamedAssetsCount: result.renamedAssets ? Object.keys(result.renamedAssets).length : 0,
          renamedAssets: result.renamedAssets,
        });

        // Records the batch as activity (it pushes back the abandon purge) and, when assets were
        // renamed (e.g., .png → .webp), their mappings, in one save. The copy read before the
        // upload is stale by now (an upload can take a while): read the session again under the
        // lock so the save cannot erase a finish or a finalization record written in the
        // meantime, and refuse to save once the session is closed.
        const renamedAssets =
          result.renamedAssets && Object.keys(result.renamedAssets).length > 0
            ? result.renamedAssets
            : undefined;
        await sessionLocks.run(req.params.sessionId, async () => {
          const fresh = await sessionRepository.findById(req.params.sessionId);
          if (!fresh) {
            throw new SessionNotFoundError(req.params.sessionId);
          }
          if (!acceptsUploads(fresh)) {
            throw new SessionInvalidError('Session no longer accepts assets', req.params.sessionId);
          }

          if (!renamedAssets) {
            await sessionRepository.save({ ...fresh, updatedAt: new Date() });
          } else {
            // Merge with existing mappings (multiple batches may add more)
            const existingMappings = fresh.assetPathMappings ?? {};
            await sessionRepository.save({
              ...fresh,
              assetPathMappings: { ...existingMappings, ...renamedAssets },
              updatedAt: new Date(),
            });
            routeLogger?.debug('Saved asset path mappings to session', {
              newMappings: Object.keys(renamedAssets).length,
              totalMappings:
                Object.keys(existingMappings).length + Object.keys(renamedAssets).length,
            });
          }
          await acknowledgeBatch(req.params.sessionId, res, routeLogger);
        });

        return res.status(200).json({
          sessionId: result.sessionId,
          publishedCount: result.published,
          errors: result.errors ?? [],
        });
      } catch (err) {
        if (err instanceof SessionNotFoundError) {
          routeLogger?.warn('Session not found', { error: err.message });
          return res.status(404).json({ status: 'session_not_found' });
        }

        if (err instanceof SessionInvalidError) {
          routeLogger?.warn('Invalid session state for assets upload', { error: err.message });
          return res.status(409).json({ status: 'invalid_session_state' });
        }

        routeLogger?.error('Error while publishing assets', {
          error: err instanceof Error ? err : new Error(String(err)),
        });
        return res.status(500).json({ status: 'error' });
      }
    })
  );

  // What the finish of this session would change. Reads only: nothing is rendered or promoted.
  if (sessionNotesStorage) {
    router.post(
      '/session/:sessionId/preview',
      asyncRoute(async (req: Request, res: Response) => {
        const { sessionId } = req.params;
        const routeLogger = log?.child({
          route: '/session/:sessionId/preview',
          method: 'POST',
          sessionId,
        });

        const parsed = PreviewSessionBodyDto.safeParse(req.body);
        if (!parsed.success) {
          routeLogger?.warn('Invalid preview payload', { error: parsed.error });
          return res.status(400).json({ status: 'invalid_payload' });
        }

        try {
          const outcome = await sessionLocks.run(sessionId, async () => {
            const session = await sessionRepository.findById(sessionId);
            if (!session) return { status: 404, body: { status: 'session_not_found' } };
            if (!acceptsUploads(session)) {
              return { status: 409, body: { status: 'invalid_session_state' } };
            }

            // A custom index is published in its folder page, never listed as a page.
            const customIndexes = new Set(
              (session.customIndexConfigs ?? []).map((config) => config.indexFilePath)
            );
            const notes = await sessionNotesStorage.loadAll(sessionId);
            return {
              status: 200,
              body: previewPublication({
                published: await stagingManager.loadAllProductionPages(),
                sent: notes.filter((note) => !customIndexes.has(note.vaultPath)),
                vaultPaths: parsed.data.vaultPaths,
                ignoredFrontmatterKeys: session.ignoredFrontmatterKeys,
              }),
            };
          });
          return res.status(outcome.status).json(outcome.body);
        } catch (err) {
          routeLogger?.error('Error while previewing session', {
            error: err instanceof Error ? err : new Error(String(err)),
          });
          return res.status(500).json({ status: 'error' });
        }
      })
    );
  }

  // Fin de session (async with job queue)
  router.post(
    '/session/:sessionId/finish',
    asyncRoute(async (req: Request, res: Response) => {
      const routeLogger = log?.child({
        route: '/session/:sessionId/finish',
        method: 'POST',
        sessionId: req.params.sessionId,
      });

      const parsed = FinishSessionBodyDto.safeParse(req.body);
      if (!parsed.success) {
        routeLogger?.warn('Invalid finish session payload', { error: parsed.error });
        return res.status(400).json({ status: 'invalid_payload' });
      }

      const command = {
        sessionId: req.params.sessionId,
        ...parsed.data,
      };

      try {
        // One finish at a time per session: the second one sees what the first recorded.
        const outcome = await sessionLocks.run(req.params.sessionId, async () => {
          // Update session status (fast)
          const result = await finishSessionHandler.handle(command);
          routeLogger?.debug('Session finished', { sessionId: result.sessionId });

          // Replayed finish: report the known job, never queue a second finalization.
          if (result.replayedFinalization) {
            const replay = await finalizationJobService.reconcileFinalization(
              result.sessionId,
              result.replayedFinalization
            );
            return { kind: 'replay', result, replay } as const;
          }

          // Queue heavy finalization work
          const jobId = await finalizationJobService.queueFinalization(
            req.params.sessionId,
            result.finalizationJobId
          );
          return { kind: 'queued', result, jobId } as const;
        });
        const { result } = outcome;

        if (outcome.kind === 'replay') {
          const { jobId, state } = outcome.replay;
          routeLogger?.info('Finish replayed, returning the existing finalization job', {
            sessionId: result.sessionId,
            jobId,
            state,
          });
          const replayBody: Record<string, unknown> = {
            sessionId: result.sessionId,
            success: true,
            jobId,
            status: state,
          };
          if (finalizationRealtimeEnabled && state !== 'completed' && state !== 'failed') {
            replayBody.realtime = realtimeInfo(req.params.sessionId, jobId);
          }
          return res.status(state === 'completed' ? 200 : 202).json(replayBody);
        }

        const { jobId } = outcome;

        routeLogger?.info('Session finalization queued', {
          sessionId: req.params.sessionId,
          jobId,
          realtimeEnabled: finalizationRealtimeEnabled,
        });

        const responseBody: Record<string, unknown> = {
          sessionId: result.sessionId,
          success: true,
          jobId,
          status: 'queued',
        };

        if (finalizationRealtimeEnabled) {
          responseBody.realtime = realtimeInfo(req.params.sessionId, jobId);
        }

        // Return immediately and let clients poll /status.
        return res.status(202).json(responseBody);
      } catch (err) {
        if (err instanceof SessionNotFoundError) {
          routeLogger?.warn('Session not found', { error: err.message });
          return res.status(404).json({ status: 'session_not_found' });
        }

        if (err instanceof SessionInvalidError) {
          routeLogger?.warn('Invalid session state for finish', { error: err.message });
          return res.status(409).json({ status: 'invalid_session_state' });
        }

        routeLogger?.error('Error while finishing session', {
          error: err instanceof Error ? err : new Error(String(err)),
        });
        return res.status(500).json({ status: 'error' });
      }
    })
  );

  // A single-use ticket, valid 30 s, that opens the finalization stream of one job. Behind the
  // API key like the rest of this router; the stream itself takes the ticket in `Authorization`.
  router.post('/session/:sessionId/finalization/ticket', (req: Request, res: Response) => {
    const { sessionId } = req.params;
    const jobId: unknown = req.body?.jobId;
    if (!finalizationRealtimeEnabled) {
      return res.status(404).json({ status: 'not_found' });
    }
    if (typeof jobId !== 'string' || !jobId) {
      return res.status(400).json({ status: 'missing_job_id' });
    }
    if (finalizationJobService.getJobStatus(jobId)?.sessionId !== sessionId) {
      return res.status(404).json({ status: 'job_not_found' });
    }
    return res.status(200).json(finalizationStreamAuth.tickets.issue(sessionId, jobId));
  });

  // Batches already processed in a session, by uploadId: a resuming client skips them.
  router.get(
    '/session/:sessionId/uploads',
    asyncRoute(async (req: Request, res: Response) => {
      const routeLogger = log?.child({
        route: '/session/:sessionId/uploads',
        method: 'GET',
        sessionId: req.params.sessionId,
      });

      try {
        const session = await sessionRepository.findById(req.params.sessionId);
        if (!session) {
          routeLogger?.warn('Session not found');
          return res.status(404).json({ status: 'session_not_found' });
        }
        const uploadIds = (await uploadAcknowledgements?.listUploads(req.params.sessionId)) ?? [];
        return res.status(200).json({ sessionId: req.params.sessionId, uploadIds });
      } catch (err) {
        routeLogger?.error('Error while listing acknowledged uploads', {
          error: err instanceof Error ? err : new Error(String(err)),
        });
        return res.status(500).json({ status: 'error' });
      }
    })
  );

  // Get session/job status
  router.get(
    '/session/:sessionId/status',
    asyncRoute(async (req: Request, res: Response) => {
      const routeLogger = log?.child({
        route: '/session/:sessionId/status',
        method: 'GET',
        sessionId: req.params.sessionId,
      });

      const job = finalizationJobService.getJobBySessionId(req.params.sessionId);

      if (!job) {
        // The job may be gone from memory (restart): the session file still knows its outcome.
        const persisted = (await sessionRepository.findById(req.params.sessionId))?.finalization;
        if (persisted) {
          routeLogger?.debug('Finalization status answered from the session file', {
            sessionId: req.params.sessionId,
            jobId: persisted.jobId,
            state: persisted.state,
          });
          return res.status(200).json(persistedFinalizationStatus(req.params.sessionId, persisted));
        }

        routeLogger?.warn('No finalization job found for session', {
          sessionId: req.params.sessionId,
        });
        return res.status(404).json({
          status: 'not_found',
          message: 'No finalization job found for this session',
        });
      }

      routeLogger?.debug('Finalization job status retrieved', {
        sessionId: req.params.sessionId,
        jobId: job.jobId,
        status: job.status,
        progress: job.progress,
      });

      return res.status(200).json({
        jobId: job.jobId,
        sessionId: job.sessionId,
        status: job.status,
        progress: job.progress,
        phase: job.phase,
        phaseTimings: job.phaseTimings,
        contentRevision: job.contentRevision,
        createdAt: job.createdAt,
        startedAt: job.startedAt,
        completedAt: job.completedAt,
        error: job.error,
        result: job.result,
      });
    })
  );

  // Abandon de session
  router.post(
    '/session/:sessionId/abort',
    asyncRoute(async (req: Request, res: Response) => {
      const routeLogger = log?.child({
        route: '/session/:sessionId/abort',
        method: 'POST',
        sessionId: req.params.sessionId,
      });

      const command = { sessionId: req.params.sessionId };

      try {
        // Under the session lock: an abort must not interleave with a finish or an upload.
        const result = await sessionLocks.run(req.params.sessionId, async () => {
          const aborted = await abortSessionHandler.handle(command);
          routeLogger?.debug('Session aborted', { sessionId: aborted.sessionId });
          try {
            await stagingManager.discardSession(req.params.sessionId);
          } catch (cleanupError) {
            routeLogger?.warn('Session aborted but staging cleanup failed', {
              error: cleanupError instanceof Error ? cleanupError.message : String(cleanupError),
            });
          }
          return aborted;
        });

        return res.status(200).json(result);
      } catch (err) {
        if (err instanceof SessionNotFoundError) {
          routeLogger?.warn('Session not found', { error: err.message });
          return res.status(404).json({ status: 'session_not_found' });
        }

        if (err instanceof SessionInvalidError) {
          routeLogger?.warn('Invalid session state for abort', { error: err.message });
          return res.status(409).json({ status: 'invalid_session_state' });
        }

        routeLogger?.error('Error while aborting session', {
          error: err instanceof Error ? err : new Error(String(err)),
        });
        return res.status(500).json({ status: 'error' });
      }
    })
  );

  return router;
}

function persistedFinalizationStatus(sessionId: string, finalization: SessionFinalization) {
  const { jobId, state, updatedAt, result, error } = finalization;
  if (state === 'completed' || state === 'failed') {
    // Same keys as the in-memory answer; a session recorded before them has neither.
    return {
      jobId,
      sessionId,
      status: state,
      progress: FINALIZATION_PHASE_PROGRESS[state],
      phase: state,
      completedAt: updatedAt,
      ...(result ? { result } : {}),
      ...(error !== undefined ? { error } : {}),
    };
  }

  return {
    jobId,
    sessionId,
    status: state === 'queued' ? 'pending' : 'processing',
    progress: 0,
    phase: state === 'queued' ? 'queued' : undefined,
  };
}

function ensureDependencies(
  dependencies: Partial<SessionControllerDependencies>
): SessionControllerDependencies {
  const missing: string[] = [];

  if (!dependencies.createSessionHandler) missing.push('createSessionHandler');
  if (!dependencies.finishSessionHandler) missing.push('finishSessionHandler');
  if (!dependencies.abortSessionHandler) missing.push('abortSessionHandler');
  if (!dependencies.notePublicationHandler) missing.push('notePublicationHandler');
  if (!dependencies.assetPublicationHandler) missing.push('assetPublicationHandler');
  if (!dependencies.stagingManager) missing.push('stagingManager');
  if (!dependencies.calloutRenderer) missing.push('calloutRenderer');
  if (!dependencies.finalizationJobService) missing.push('finalizationJobService');
  if (!dependencies.finalizationStreamAuth) missing.push('finalizationStreamAuth');
  if (!dependencies.sessionRepository) missing.push('sessionRepository');

  if (missing.length > 0) {
    throw new Error(`Cannot build session controller, missing dependencies: ${missing.join(', ')}`);
  }

  return dependencies as SessionControllerDependencies;
}

function parseBytesLimit(value: string | number): number {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    return value;
  }

  if (typeof value === 'string') {
    const match = new RegExp(/^(\d+(?:\.\d+)?)\s*(kb|mb|gb)?$/i).exec(value.trim());
    if (match) {
      const amount = Number.parseFloat(match[1]);
      const unit = match[2]?.toLowerCase();
      if (unit === 'gb') return Math.floor(amount * 1024 * 1024 * 1024);
      if (unit === 'mb') return Math.floor(amount * 1024 * 1024);
      if (unit === 'kb') return Math.floor(amount * 1024);
      return Math.floor(amount);
    }
  }

  return 50 * 1024 * 1024;
}
