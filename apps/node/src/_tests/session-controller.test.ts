import { SessionInvalidError, SessionNotesStorageError, SessionNotFoundError } from '@core-domain';
import express from 'express';
import request from 'supertest';

import * as clientProtocol from '../infra/http/express/client-protocol';
import {
  createSessionController,
  SessionControllerBuilder,
} from '../infra/http/express/controllers/session-controller';
import { FinalizationStreamTicketService } from '../infra/http/express/finalization-stream-ticket.service';
import { KeyedMutex } from '../infra/sessions/keyed-mutex';

describe('sessionController', () => {
  const createSessionHandler = {
    handle: jest.fn().mockResolvedValue({ sessionId: 's1', success: true }),
  };
  const finishSessionHandler = {
    handle: jest.fn().mockResolvedValue({ sessionId: 's1', success: true }),
  };
  const abortSessionHandler = {
    handle: jest.fn().mockResolvedValue({ sessionId: 's1', success: true }),
  };
  const uploadNotesHandler = {
    handle: jest.fn().mockResolvedValue({ sessionId: 's1', published: 0, errors: [] }),
  };
  const uploadAssetsHandler = {
    handle: jest.fn().mockResolvedValue({ sessionId: 's1', published: 0, errors: [] }),
  };
  const calloutRenderer = {
    extendFromStyles: jest.fn(),
  };
  const stagingManager = {
    promoteSession: jest.fn().mockResolvedValue(undefined),
    discardSession: jest.fn().mockResolvedValue(undefined),
  };

  const sessionRepository = {
    findById: jest.fn().mockResolvedValue({
      id: 's1',
      status: 'active',
      folderDisplayNames: { '/test': 'Test Display Name' },
    }),
    save: jest.fn().mockResolvedValue(undefined),
  };

  let lastFinalizationJobService: {
    queueFinalization: jest.Mock;
    reconcileFinalization: jest.Mock;
    getJobBySessionId: jest.Mock;
    getJobStatus: jest.Mock;
  };

  let lastStreamTickets: FinalizationStreamTicketService;

  const buildApp = (options?: {
    finalizationRealtimeEnabled?: boolean;
    legacyStreamToken?: boolean;
    uploadAcknowledgements?: {
      recordUpload: jest.Mock;
      listUploads: jest.Mock;
    };
  }) => {
    const app = express();
    app.use(express.json());
    // Stands for the chunked upload middleware, which hands the uploadId of a reassembled batch.
    app.use((req, res, next) => {
      const uploadId = req.header('x-test-upload-id');
      if (uploadId) res.locals.uploadId = uploadId;
      // Stands for the API key middleware, which records the authenticated client id.
      const apiClientId = req.header('x-test-api-client-id');
      if (apiClientId) res.locals.apiClientId = apiClientId;
      next();
    });

    const finalizationJobService = {
      queueFinalization: jest.fn().mockResolvedValue('test-job-id'),
      reconcileFinalization: jest.fn(async (_sessionId: string, persisted: unknown) => persisted),
      getJobBySessionId: jest.fn().mockReturnValue({
        jobId: 'test-job-id',
        sessionId: 'abc',
        status: 'processing',
        progress: 50,
        phase: 'rendering_html',
        createdAt: '2026-03-25T09:00:00.000Z',
        startedAt: '2026-03-25T09:00:01.000Z',
        completedAt: undefined,
        error: undefined,
        result: undefined,
      }),
      getJobStatus: jest.fn(),
    } as any;
    lastFinalizationJobService = finalizationJobService;
    lastStreamTickets = new FinalizationStreamTicketService();
    const legacyTokens = {
      createToken: jest.fn().mockReturnValue({
        token: 'signed-token',
        expiresAt: '2026-03-25T09:15:00.000Z',
      }),
    } as any;

    const builder = new SessionControllerBuilder();
    if (options?.uploadAcknowledgements) {
      builder.withUploadAcknowledgements(options.uploadAcknowledgements);
    }
    app.use(
      builder
        .withCreateSessionHandler(createSessionHandler as any)
        .withFinishSessionHandler(finishSessionHandler as any)
        .withAbortSessionHandler(abortSessionHandler as any)
        .withNotePublicationHandler(uploadNotesHandler as any)
        .withAssetPublicationHandler(uploadAssetsHandler as any)
        .withStagingManager(stagingManager as any)
        .withCalloutRenderer(calloutRenderer as any)
        .withFinalizationJobService(finalizationJobService)
        .withFinalizationStreamAuth({
          tickets: lastStreamTickets,
          legacyTokens: options?.legacyStreamToken ? legacyTokens : undefined,
        })
        .withSessionRepository(sessionRepository as any)
        .withFinalizationRealtimeEnabled(options?.finalizationRealtimeEnabled ?? true)
        .build()
    );
    return app;
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('creates session with valid payload', async () => {
    const app = buildApp();
    const res = await request(app)
      .post('/session/start')
      .send({
        notesPlanned: 1,
        assetsPlanned: 1,
        batchConfig: { maxBytesPerRequest: 1000 },
      });
    expect(res.status).toBe(201);
    expect(res.body.maxBytesPerRequest).toBe(1000);
    expect(createSessionHandler.handle).toHaveBeenCalled();
  });

  it('announces its protocol version and accepts a plugin that sends one', async () => {
    const res = await request(buildApp())
      .post('/session/start')
      .send({
        notesPlanned: 1,
        assetsPlanned: 1,
        batchConfig: { maxBytesPerRequest: 1000 },
        protocolVersion: 1,
      });

    expect(res.status).toBe(201);
    expect(res.body.protocolVersion).toBe(1);
  });

  it('answers 426 to an outdated plugin before validating the body or creating a session', async () => {
    const supported = jest
      .spyOn(clientProtocol, 'isClientProtocolSupported')
      .mockReturnValueOnce(false);
    createSessionHandler.handle.mockClear();

    const res = await request(buildApp())
      .post('/session/start')
      .send({ protocolVersion: 1, shape: 'of an older contract' });

    expect(res.status).toBe(426);
    expect(res.body.status).toBe('incompatible_client');
    expect(createSessionHandler.handle).not.toHaveBeenCalled();
    supported.mockRestore();
  });

  it('returns authoritative source hashes keyed by vaultPath when provided', async () => {
    createSessionHandler.handle.mockResolvedValueOnce({
      sessionId: 's1',
      success: true,
      existingSourceNoteHashesByVaultPath: {
        'notes/a.md': 'hash-a',
      },
      pipelineChanged: false,
    });
    const app = buildApp();

    const res = await request(app)
      .post('/session/start')
      .send({
        notesPlanned: 1,
        assetsPlanned: 1,
        batchConfig: { maxBytesPerRequest: 1000 },
      });

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      existingSourceNoteHashesByVaultPath: {
        'notes/a.md': 'hash-a',
      },
      pipelineChanged: false,
    });
  });

  it('passes the deduplication flag to session creation', async () => {
    const app = buildApp();
    const res = await request(app)
      .post('/session/start')
      .send({
        notesPlanned: 1,
        assetsPlanned: 1,
        batchConfig: { maxBytesPerRequest: 1000 },
        deduplicationEnabled: false,
      });

    expect(res.status).toBe(201);
    expect(createSessionHandler.handle).toHaveBeenCalledWith(
      expect.objectContaining({
        deduplicationEnabled: false,
      })
    );
  });

  it('passes ignore rules to session creation', async () => {
    const app = buildApp();
    const res = await request(app)
      .post('/session/start')
      .send({
        notesPlanned: 1,
        assetsPlanned: 1,
        batchConfig: { maxBytesPerRequest: 1000 },
        ignoreRules: [{ property: 'publish', ignoreIf: false }],
      });

    expect(res.status).toBe(201);
    expect(createSessionHandler.handle).toHaveBeenCalledWith(
      expect.objectContaining({
        ignoreRules: [{ property: 'publish', ignoreIf: false }],
      })
    );
  });

  it('passes the ignored frontmatter keys to session creation and keeps them optional', async () => {
    const app = buildApp();
    const body = {
      notesPlanned: 1,
      assetsPlanned: 1,
      batchConfig: { maxBytesPerRequest: 1000 },
    };

    const withKeys = await request(app)
      .post('/session/start')
      .send({ ...body, ignoredFrontmatterKeys: ['secret', 'meta.internal'] });
    expect(withKeys.status).toBe(201);
    expect(createSessionHandler.handle).toHaveBeenLastCalledWith(
      expect.objectContaining({ ignoredFrontmatterKeys: ['secret', 'meta.internal'] })
    );

    const withoutKeys = await request(app).post('/session/start').send(body);
    expect(withoutKeys.status).toBe(201);
    expect(createSessionHandler.handle).toHaveBeenLastCalledWith(
      expect.objectContaining({ ignoredFrontmatterKeys: undefined })
    );

    const invalid = await request(app)
      .post('/session/start')
      .send({ ...body, ignoredFrontmatterKeys: 'secret' });
    expect(invalid.status).toBe(400);
  });

  it('passes the authenticated API client id to session creation', async () => {
    const app = buildApp();
    const body = { notesPlanned: 1, assetsPlanned: 1, batchConfig: { maxBytesPerRequest: 1000 } };

    const res = await request(app)
      .post('/session/start')
      .set('x-test-api-client-id', 'laptop')
      .send(body);
    expect(res.status).toBe(201);
    expect(createSessionHandler.handle).toHaveBeenLastCalledWith(
      expect.objectContaining({ apiClientId: 'laptop' })
    );

    await request(app).post('/session/start').send(body);
    expect(createSessionHandler.handle).toHaveBeenLastCalledWith(
      expect.objectContaining({ apiClientId: undefined })
    );
  });

  it('rejects invalid create payload', async () => {
    const app = buildApp();
    const res = await request(app).post('/session/start').send({});
    expect(res.status).toBe(400);
  });

  it('finishes session and maps domain errors', async () => {
    const app = buildApp();
    finishSessionHandler.handle.mockRejectedValueOnce(new SessionNotFoundError('missing'));
    const res404 = await request(app).post('/session/abc/finish').send({
      notesProcessed: 1,
      assetsProcessed: 1,
    });
    expect(res404.status).toBe(404);

    finishSessionHandler.handle.mockRejectedValueOnce(new SessionInvalidError('invalid', 'abc'));
    const res409 = await request(app).post('/session/abc/finish').send({
      notesProcessed: 1,
      assetsProcessed: 1,
    });
    expect(res409.status).toBe(409);

    finishSessionHandler.handle.mockResolvedValueOnce({ sessionId: 'abc', success: true });
    const resOk = await request(app).post('/session/abc/finish').send({
      notesProcessed: 1,
      assetsProcessed: 1,
    });
    expect(resOk.status).toBe(202);
    expect(resOk.body).toMatchObject({
      sessionId: 'abc',
      success: true,
      jobId: 'test-job-id',
      status: 'queued',
      realtime: {
        transport: 'sse',
        streamUrl: '/events/session/abc/finalization?jobId=test-job-id',
        ticketUrl: '/api/session/abc/finalization/ticket',
      },
    });
  });

  // The stream is opened with a single-use ticket obtained by POST: the finish
  // response carries nothing that would open it from a URL.
  it('returns no stream credential in the finish response', async () => {
    finishSessionHandler.handle.mockResolvedValueOnce({ sessionId: 'abc', success: true });
    const app = buildApp();

    const res = await request(app).post('/session/abc/finish').send({
      notesProcessed: 1,
      assetsProcessed: 1,
    });

    expect(Object.keys(res.body.realtime).sort()).toEqual(['streamUrl', 'ticketUrl', 'transport']);
  });

  it('keeps the legacy signed token in the finish response under ADMIN_LEGACY_STREAM_TOKEN', async () => {
    finishSessionHandler.handle.mockResolvedValueOnce({ sessionId: 'abc', success: true });
    const app = buildApp({ legacyStreamToken: true });

    const res = await request(app).post('/session/abc/finish').send({
      notesProcessed: 1,
      assetsProcessed: 1,
    });

    expect(res.body.realtime).toMatchObject({
      ticketUrl: '/api/session/abc/finalization/ticket',
      token: 'signed-token',
      expiresAt: '2026-03-25T09:15:00.000Z',
    });
    expect(res.body.realtime.streamUrl).not.toContain('token=');
  });

  describe('POST /session/:sessionId/finalization/ticket', () => {
    const jobOfSession = (sessionId: string) => ({
      jobId: 'job-1',
      sessionId,
      status: 'processing',
      progress: 10,
    });

    it('issues a ticket valid 30 s for the session and the job', async () => {
      const app = buildApp();
      lastFinalizationJobService.getJobStatus.mockReturnValue(jobOfSession('abc'));
      const before = Date.now();

      const res = await request(app)
        .post('/session/abc/finalization/ticket')
        .send({ jobId: 'job-1' });

      expect(res.status).toBe(200);
      expect(Date.parse(res.body.expiresAt) - before).toBeGreaterThanOrEqual(30_000);
      expect(Date.parse(res.body.expiresAt) - before).toBeLessThan(31_000);
      expect(lastStreamTickets.consume(res.body.ticket, 'abc', 'job-1')).toEqual({ ok: true });
    });

    it('refuses a job of another session', async () => {
      const app = buildApp();
      lastFinalizationJobService.getJobStatus.mockReturnValue(jobOfSession('other'));

      const res = await request(app)
        .post('/session/abc/finalization/ticket')
        .send({ jobId: 'job-1' });

      expect(res.status).toBe(404);
      expect(res.body).toEqual({ status: 'job_not_found' });
    });

    it.each([
      ['no jobId', {}],
      ['an empty jobId', { jobId: '' }],
      ['a jobId that is not a string', { jobId: 42 }],
    ])('refuses %s', async (_label, body) => {
      const app = buildApp();

      const res = await request(app).post('/session/abc/finalization/ticket').send(body);

      expect(res.status).toBe(400);
    });

    it('is not served when realtime finalization is disabled', async () => {
      const app = buildApp({ finalizationRealtimeEnabled: false });
      lastFinalizationJobService.getJobStatus.mockReturnValue(jobOfSession('abc'));

      const res = await request(app)
        .post('/session/abc/finalization/ticket')
        .send({ jobId: 'job-1' });

      expect(res.status).toBe(404);
    });
  });

  it('can omit realtime metadata for a poll-only rollout', async () => {
    finishSessionHandler.handle.mockResolvedValueOnce({ sessionId: 'abc', success: true });
    const app = buildApp({ finalizationRealtimeEnabled: false });

    const res = await request(app).post('/session/abc/finish').send({
      notesProcessed: 1,
      assetsProcessed: 1,
    });

    expect(res.status).toBe(202);
    expect(res.body).toMatchObject({
      sessionId: 'abc',
      success: true,
      jobId: 'test-job-id',
      status: 'queued',
    });
    expect(res.body).not.toHaveProperty('realtime');
  });

  it('returns the existing polling status payload unchanged', async () => {
    const app = buildApp();
    const res = await request(app).get('/session/abc/status');

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      jobId: 'test-job-id',
      sessionId: 'abc',
      status: 'processing',
      progress: 50,
      phase: 'rendering_html',
      createdAt: '2026-03-25T09:00:00.000Z',
      startedAt: '2026-03-25T09:00:01.000Z',
    });
    expect(res.body).not.toHaveProperty('realtime');
  });

  it('returns 400 on invalid finish payload', async () => {
    const app = buildApp();
    const res = await request(app).post('/session/abc/finish').send({ notesProcessed: 'oops' });
    expect(res.status).toBe(400);
  });

  describe('vault paths sent with the finish', () => {
    it('passes the vault paths of the body to the finish handler', async () => {
      const app = buildApp();

      const res = await request(app)
        .post('/session/abc/finish')
        .send({ notesProcessed: 1, assetsProcessed: 0, vaultPaths: ['A.md', 'Dossier/B.md'] });

      expect(res.status).toBe(202);
      expect(finishSessionHandler.handle).toHaveBeenCalledWith(
        expect.objectContaining({ sessionId: 'abc', vaultPaths: ['A.md', 'Dossier/B.md'] })
      );
    });

    it('passes an empty vault path list to the finish handler', async () => {
      const app = buildApp();

      await request(app)
        .post('/session/abc/finish')
        .send({ notesProcessed: 0, assetsProcessed: 0, vaultPaths: [] });

      expect(finishSessionHandler.handle).toHaveBeenCalledWith(
        expect.objectContaining({ sessionId: 'abc', vaultPaths: [] })
      );
    });

    it('returns 400 when the vault paths are not a list of strings', async () => {
      const app = buildApp();

      const res = await request(app)
        .post('/session/abc/finish')
        .send({ notesProcessed: 1, assetsProcessed: 0, vaultPaths: 'oops' });

      expect(res.status).toBe(400);
      expect(finishSessionHandler.handle).not.toHaveBeenCalled();
    });

    it('still accepts a finish without vault paths from an older client', async () => {
      const app = buildApp();

      const res = await request(app)
        .post('/session/abc/finish')
        .send({ notesProcessed: 1, assetsProcessed: 0 });

      expect(res.status).toBe(202);
      expect(finishSessionHandler.handle.mock.calls[0][0]).not.toHaveProperty('vaultPaths');
    });
  });

  it('aborts session', async () => {
    const app = buildApp();
    const res = await request(app).post('/session/abc/abort').send({});
    expect(res.status).toBe(200);
    expect(abortSessionHandler.handle).toHaveBeenCalledWith({ sessionId: 'abc' });
  });

  it('returns 200 when abort cleanup fails after session state update', async () => {
    stagingManager.discardSession.mockRejectedValueOnce(new Error('cleanup failed'));

    const app = buildApp();
    const res = await request(app).post('/session/abc/abort').send({});

    expect(res.status).toBe(200);
    expect(abortSessionHandler.handle).toHaveBeenCalledWith({ sessionId: 'abc' });
  });

  it('uploads notes and assets', async () => {
    const app = buildApp();

    const notesRes = await request(app)
      .post('/session/abc/notes/upload')
      .send({
        notes: [
          {
            noteId: '1',
            title: 'T',
            content: 'c',
            publishedAt: new Date().toISOString(),
            routing: { fullPath: '/t', slug: 't', path: '/t', routeBase: '/t' },
            eligibility: { isPublishable: true },
            vaultPath: 'v',
            relativePath: 'r',
            frontmatter: { tags: [], flat: {}, nested: {} },
            folderConfig: {
              id: 'f',
              vaultFolder: 'v',
              routeBase: '/t',
              vpsId: 'vps',
              sanitization: [],
            },
          },
        ],
      });
    expect(notesRes.status).toBe(200);
    expect(uploadNotesHandler.handle).toHaveBeenCalled();

    const assetsRes = await request(app)
      .post('/session/abc/assets/upload')
      .send({
        assets: [
          {
            fileName: 'a',
            mimeType: 'text/plain',
            contentBase64: 'YQ==',
            relativePath: 'a',
            vaultPath: 'a',
          },
        ],
      });
    expect(assetsRes.status).toBe(200);
    expect(uploadAssetsHandler.handle).toHaveBeenCalled();
  });

  it('returns the source hashes of the images that the server optimized', async () => {
    createSessionHandler.handle.mockResolvedValueOnce({
      sessionId: 's1',
      success: true,
      existingSourceHashes: ['source-hash-a'],
    });

    const res = await request(buildApp())
      .post('/session/start')
      .send({ notesPlanned: 1, assetsPlanned: 1, batchConfig: { maxBytesPerRequest: 1000 } });

    expect(res.status).toBe(201);
    expect(res.body.existingSourceHashes).toEqual(['source-hash-a']);
  });

  it('answers an empty list of source hashes when the handler has none', async () => {
    const res = await request(buildApp())
      .post('/session/start')
      .send({ notesPlanned: 1, assetsPlanned: 1, batchConfig: { maxBytesPerRequest: 1000 } });

    expect(res.body.existingSourceHashes).toEqual([]);
  });

  it('passes the skipped images of an upload to the asset handler', async () => {
    const skippedImages = [{ relativePath: 'a.png', sourceHash: 'source-hash-a' }];

    const res = await request(buildApp())
      .post('/session/abc/assets/upload')
      .send({ skippedImages });

    expect(res.status).toBe(200);
    expect(uploadAssetsHandler.handle).toHaveBeenLastCalledWith(
      expect.objectContaining({ skippedImages })
    );
  });
  it('propagates non-deduplicated mode to asset uploads', async () => {
    sessionRepository.findById.mockResolvedValueOnce({
      id: 'abc',
      status: 'active',
      deduplicationEnabled: false,
    } as any);

    const app = buildApp();
    const assetsRes = await request(app)
      .post('/session/abc/assets/upload')
      .send({
        assets: [
          {
            fileName: 'a',
            mimeType: 'text/plain',
            contentBase64: 'YQ==',
            relativePath: 'a',
            vaultPath: 'a',
          },
        ],
      });

    expect(assetsRes.status).toBe(200);
    expect(uploadAssetsHandler.handle).toHaveBeenCalledWith(
      expect.objectContaining({
        deduplicationEnabled: false,
      })
    );
  });

  it('passes session folder display names through to note uploads', async () => {
    sessionRepository.findById.mockResolvedValueOnce({
      id: 'abc',
      folderDisplayNames: { '/test': 'Test Display Name' },
    } as any);

    const app = buildApp();

    const notesRes = await request(app)
      .post('/session/abc/notes/upload')
      .send({
        notes: [
          {
            noteId: '1',
            title: 'T',
            content: 'c',
            publishedAt: new Date().toISOString(),
            routing: { fullPath: 'Vault/T.md', slug: '', path: '', routeBase: '/t' },
            eligibility: { isPublishable: true },
            vaultPath: 'v',
            relativePath: 'r',
            frontmatter: { tags: [], flat: {}, nested: {} },
            folderConfig: {
              id: 'f',
              vaultFolder: 'v',
              routeBase: '/t',
              vpsId: 'vps',
              sanitization: [],
            },
          },
        ],
      });

    expect(notesRes.status).toBe(200);
    expect(uploadNotesHandler.handle).toHaveBeenCalledWith(
      expect.objectContaining({
        folderDisplayNames: { '/test': 'Test Display Name' },
      })
    );
  });

  it('accepts lean source-package note payloads', async () => {
    sessionRepository.findById.mockResolvedValueOnce({
      id: 'abc',
      folderDisplayNames: { '/test': 'Test Display Name' },
    } as any);

    const app = buildApp();

    const notesRes = await request(app)
      .post('/session/abc/notes/upload')
      .send({
        notes: [
          {
            noteId: '1',
            title: 'T',
            content: 'c',
            publishedAt: new Date().toISOString(),
            eligibility: { isPublishable: true },
            vaultPath: 'v',
            relativePath: 'r',
            frontmatter: { tags: [], flat: {}, nested: {} },
            folderConfig: {
              id: 'f',
              vaultFolder: 'v',
              routeBase: '/t',
              vpsId: 'vps',
              sanitization: [],
            },
          },
        ],
      });

    expect(notesRes.status).toBe(200);
    expect(uploadNotesHandler.handle).toHaveBeenCalledWith(
      expect.objectContaining({
        notes: [
          expect.not.objectContaining({
            routing: expect.anything(),
          }),
        ],
      })
    );
  });

  it('rejects invalid notes payload', async () => {
    const app = buildApp();
    const res = await request(app).post('/session/abc/notes/upload').send({ notes: [] });
    expect(res.status).toBe(400);
    expect(uploadNotesHandler.handle).not.toHaveBeenCalled();
  });

  it('rejects invalid assets payload', async () => {
    const app = buildApp();
    const res = await request(app).post('/session/abc/assets/upload').send({ assets: [] });
    expect(res.status).toBe(400);
    expect(uploadAssetsHandler.handle).not.toHaveBeenCalled();
  });

  it('returns 500 when finish handler throws generic error', async () => {
    const app = buildApp();
    finishSessionHandler.handle.mockRejectedValueOnce(new Error('boom'));
    const res = await request(app).post('/session/abc/finish').send({
      notesProcessed: 1,
      assetsProcessed: 1,
    });
    expect(res.status).toBe(500);
  });

  describe('finish replay', () => {
    it('returns the existing job with 202 and queues nothing while it is in progress', async () => {
      const app = buildApp();
      finishSessionHandler.handle.mockResolvedValueOnce({
        sessionId: 'abc',
        success: true,
        replayedFinalization: { jobId: 'job-1', state: 'processing' },
      });

      const res = await request(app)
        .post('/session/abc/finish')
        .send({ notesProcessed: 1, assetsProcessed: 0 });

      expect(res.status).toBe(202);
      expect(res.body).toMatchObject({ jobId: 'job-1', status: 'processing', success: true });
      expect(lastFinalizationJobService.queueFinalization).not.toHaveBeenCalled();
    });

    it('returns 200 when the existing job is already completed', async () => {
      const app = buildApp();
      finishSessionHandler.handle.mockResolvedValueOnce({
        sessionId: 'abc',
        success: true,
        replayedFinalization: { jobId: 'job-1', state: 'completed' },
      });

      const res = await request(app)
        .post('/session/abc/finish')
        .send({ notesProcessed: 1, assetsProcessed: 0 });

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ jobId: 'job-1', status: 'completed', success: true });
      expect(lastFinalizationJobService.queueFinalization).not.toHaveBeenCalled();
    });
  });

  describe('finish replay reconciliation', () => {
    it('reports the state the job service reconciled, not the stale disk state', async () => {
      const app = buildApp();
      finishSessionHandler.handle.mockResolvedValueOnce({
        sessionId: 'abc',
        success: true,
        replayedFinalization: { jobId: 'job-1', state: 'processing' },
      });
      lastFinalizationJobService.reconcileFinalization.mockResolvedValueOnce({
        jobId: 'job-1',
        state: 'queued',
      });

      const res = await request(app)
        .post('/session/abc/finish')
        .send({ notesProcessed: 1, assetsProcessed: 0 });

      expect(lastFinalizationJobService.reconcileFinalization).toHaveBeenCalledWith('abc', {
        jobId: 'job-1',
        state: 'processing',
      });
      expect(res.status).toBe(202);
      expect(res.body).toMatchObject({ jobId: 'job-1', status: 'queued' });
    });

    it('queues the job id recorded by the finish handler', async () => {
      const app = buildApp();
      finishSessionHandler.handle.mockResolvedValueOnce({
        sessionId: 'abc',
        success: true,
        finalizationJobId: 'pre-recorded-job',
      });

      await request(app)
        .post('/session/abc/finish')
        .send({ notesProcessed: 1, assetsProcessed: 0 });

      expect(lastFinalizationJobService.queueFinalization).toHaveBeenCalledWith(
        'abc',
        'pre-recorded-job'
      );
    });
  });

  describe('status without an in-memory job', () => {
    it('answers from the session when the finalization completed before a restart', async () => {
      const app = buildApp();
      lastFinalizationJobService.getJobBySessionId.mockReturnValueOnce(undefined);
      sessionRepository.findById.mockResolvedValueOnce({
        id: 'abc',
        finalization: { jobId: 'job-1', state: 'completed', updatedAt: '2026-12-02T10:00:00.000Z' },
      });

      const res = await request(app).get('/session/abc/status');

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({
        jobId: 'job-1',
        sessionId: 'abc',
        status: 'completed',
        progress: 100,
        phase: 'completed',
      });
    });

    it('reports a pending job when the session says the finalization is still queued', async () => {
      const app = buildApp();
      lastFinalizationJobService.getJobBySessionId.mockReturnValueOnce(undefined);
      sessionRepository.findById.mockResolvedValueOnce({
        id: 'abc',
        finalization: { jobId: 'job-1', state: 'queued', updatedAt: '2026-12-02T10:00:00.000Z' },
      });

      const res = await request(app).get('/session/abc/status');

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ jobId: 'job-1', status: 'pending', progress: 0 });
    });

    it('returns the recorded result when the finalization completed before a restart', async () => {
      const app = buildApp();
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
      };
      lastFinalizationJobService.getJobBySessionId.mockReturnValueOnce(undefined);
      sessionRepository.findById.mockResolvedValueOnce({
        id: 'abc',
        finalization: {
          jobId: 'job-1',
          state: 'completed',
          updatedAt: '2026-12-02T10:00:00.000Z',
          result,
        },
      });

      const res = await request(app).get('/session/abc/status');

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ status: 'completed', result });
      expect(res.body).not.toHaveProperty('error');
    });

    it('returns the recorded error when the finalization failed before a restart', async () => {
      const app = buildApp();
      lastFinalizationJobService.getJobBySessionId.mockReturnValueOnce(undefined);
      sessionRepository.findById.mockResolvedValueOnce({
        id: 'abc',
        finalization: {
          jobId: 'job-1',
          state: 'failed',
          updatedAt: '2026-12-02T10:00:00.000Z',
          error: 'Promotion failed: disk full',
        },
      });

      const res = await request(app).get('/session/abc/status');

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({
        status: 'failed',
        error: 'Promotion failed: disk full',
      });
      expect(res.body).not.toHaveProperty('result');
    });

    it.each(['completed', 'failed'] as const)(
      'adds no result and no error for a %s session recorded without them',
      async (state) => {
        const app = buildApp();
        lastFinalizationJobService.getJobBySessionId.mockReturnValueOnce(undefined);
        sessionRepository.findById.mockResolvedValueOnce({
          id: 'abc',
          finalization: { jobId: 'job-1', state, updatedAt: '2026-12-02T10:00:00.000Z' },
        });

        const res = await request(app).get('/session/abc/status');

        expect(res.status).toBe(200);
        expect(res.body).toMatchObject({ jobId: 'job-1', status: state });
        expect(res.body).not.toHaveProperty('result');
        expect(res.body).not.toHaveProperty('error');
      }
    );

    it('answers 404 when neither a job nor a finalization record exists', async () => {
      const app = buildApp();
      lastFinalizationJobService.getJobBySessionId.mockReturnValueOnce(undefined);
      sessionRepository.findById.mockResolvedValueOnce({ id: 'abc' });

      const res = await request(app).get('/session/abc/status');

      expect(res.status).toBe(404);
    });
  });

  describe('notes upload storage failures', () => {
    const notesBody = {
      notes: [
        {
          noteId: '1',
          title: 'T',
          content: 'c',
          publishedAt: new Date().toISOString(),
          routing: { fullPath: '/t', slug: 't', path: '/t', routeBase: '/t' },
          eligibility: { isPublishable: true },
          vaultPath: 'v',
          relativePath: 'r',
          frontmatter: { tags: [], flat: {}, nested: {} },
          folderConfig: {
            id: 'f',
            vaultFolder: 'v',
            routeBase: '/t',
            vpsId: 'vps',
            sanitization: [],
          },
        },
      ],
    };

    it('answers 500 with a stable status when the notes cannot be written', async () => {
      const app = buildApp();
      uploadNotesHandler.handle.mockRejectedValueOnce(
        new SessionNotesStorageError('abc', new Error('EIO'))
      );

      const res = await request(app).post('/session/abc/notes/upload').send(notesBody);

      expect(res.status).toBe(500);
      expect(res.body).toEqual({ status: 'notes_storage_failed' });
    });

    it('answers 507 when the disk is full', async () => {
      const app = buildApp();
      uploadNotesHandler.handle.mockRejectedValueOnce(
        new SessionNotesStorageError('abc', Object.assign(new Error('full'), { code: 'ENOSPC' }))
      );

      const res = await request(app).post('/session/abc/notes/upload').send(notesBody);

      expect(res.status).toBe(507);
      expect(res.body).toEqual({ status: 'insufficient_storage' });
    });

    it('answers 404 when the session does not exist', async () => {
      const app = buildApp();
      uploadNotesHandler.handle.mockRejectedValueOnce(new SessionNotFoundError('abc'));

      const res = await request(app).post('/session/abc/notes/upload').send(notesBody);

      expect(res.status).toBe(404);
      expect(res.body).toEqual({ status: 'session_not_found' });
    });
  });

  describe('assets upload and the session state', () => {
    const assetsBody = {
      assets: [
        {
          fileName: 'a.png',
          mimeType: 'image/png',
          contentBase64: 'YQ==',
          relativePath: 'a.png',
          vaultPath: 'a.png',
        },
      ],
    };

    it('answers 404 and publishes nothing when the session does not exist', async () => {
      const app = buildApp();
      sessionRepository.findById.mockResolvedValueOnce(null);

      const res = await request(app).post('/session/abc/assets/upload').send(assetsBody);

      expect(res.status).toBe(404);
      expect(res.body).toEqual({ status: 'session_not_found' });
      expect(uploadAssetsHandler.handle).not.toHaveBeenCalled();
    });

    it('answers 409 and publishes nothing when the session no longer accepts uploads', async () => {
      const app = buildApp();
      sessionRepository.findById.mockResolvedValueOnce({ id: 'abc', status: 'finished' });

      const res = await request(app).post('/session/abc/assets/upload').send(assetsBody);

      expect(res.status).toBe(409);
      expect(res.body).toEqual({ status: 'invalid_session_state' });
      expect(uploadAssetsHandler.handle).not.toHaveBeenCalled();
    });

    it('merges the renamed assets into a fresh copy of the session, not the stale one', async () => {
      const app = buildApp();
      uploadAssetsHandler.handle.mockResolvedValueOnce({
        sessionId: 'abc',
        published: 1,
        errors: [],
        renamedAssets: { 'a.png': 'a.webp' },
      });
      sessionRepository.findById
        .mockResolvedValueOnce({ id: 'abc', status: 'active' })
        .mockResolvedValueOnce({
          id: 'abc',
          status: 'active',
          assetPathMappings: { 'b.png': 'b.webp' },
        });

      const res = await request(app).post('/session/abc/assets/upload').send(assetsBody);

      expect(res.status).toBe(200);
      expect(sessionRepository.save).toHaveBeenCalledWith({
        id: 'abc',
        status: 'active',
        assetPathMappings: { 'b.png': 'b.webp', 'a.png': 'a.webp' },
        updatedAt: expect.any(Date),
      });
    });

    it('never overwrites the finalization record when a finish came in meanwhile', async () => {
      const app = buildApp();
      uploadAssetsHandler.handle.mockResolvedValueOnce({
        sessionId: 'abc',
        published: 1,
        errors: [],
        renamedAssets: { 'a.png': 'a.webp' },
      });
      sessionRepository.findById
        .mockResolvedValueOnce({ id: 'abc', status: 'active' })
        .mockResolvedValueOnce({
          id: 'abc',
          status: 'finished',
          finalization: { jobId: 'job-1', state: 'queued', updatedAt: '2026-12-02T10:00:00.000Z' },
        });

      const res = await request(app).post('/session/abc/assets/upload').send(assetsBody);

      expect(res.status).toBe(409);
      expect(sessionRepository.save).not.toHaveBeenCalled();
    });
  });

  describe('activity recorded by an accepted upload', () => {
    const lastActivity = new Date('2026-01-01T00:00:00.000Z');
    const stored = {
      id: 'abc',
      status: 'active',
      notesPlanned: 3,
      assetsPlanned: 2,
      notesProcessed: 1,
      assetsProcessed: 1,
      createdAt: new Date('2025-12-31T00:00:00.000Z'),
      updatedAt: lastActivity,
      folderDisplayNames: { '/test': 'Test Display Name' },
      assetPathMappings: { 'b.png': 'b.webp' },
      deduplicationEnabled: true,
    };
    const notesBody = {
      notes: [
        {
          noteId: '1',
          title: 'T',
          content: 'c',
          publishedAt: new Date().toISOString(),
          routing: { fullPath: '/t', slug: 't', path: '/t', routeBase: '/t' },
          eligibility: { isPublishable: true },
          vaultPath: 'v',
          relativePath: 'r',
          frontmatter: { tags: [], flat: {}, nested: {} },
          folderConfig: {
            id: 'f',
            vaultFolder: 'v',
            routeBase: '/t',
            vpsId: 'vps',
            sanitization: [],
          },
        },
      ],
    };
    const assetsBody = {
      assets: [
        {
          fileName: 'a.png',
          mimeType: 'image/png',
          contentBase64: 'YQ==',
          relativePath: 'a.png',
          vaultPath: 'a.png',
        },
      ],
    };
    const storedWith = (overrides: Record<string, unknown>) => {
      sessionRepository.findById.mockImplementation(async () => ({ ...stored, ...overrides }));
    };
    const savedSession = () => {
      expect(sessionRepository.save).toHaveBeenCalledTimes(1);
      return sessionRepository.save.mock.calls[0][0];
    };

    beforeEach(() => {
      storedWith({});
    });

    afterEach(() => {
      sessionRepository.findById.mockImplementation(async () => ({
        id: 's1',
        status: 'active',
        folderDisplayNames: { '/test': 'Test Display Name' },
      }));
    });

    it('saves the session with a fresh activity date after a notes batch, keeping its fields', async () => {
      const app = buildApp();

      const res = await request(app).post('/session/abc/notes/upload').send(notesBody);

      expect(res.status).toBe(200);
      const saved = savedSession();
      expect(saved).toEqual({ ...stored, updatedAt: expect.any(Date) });
      expect(saved.updatedAt.getTime()).toBeGreaterThan(lastActivity.getTime());
    });

    it('saves the session with a fresh activity date after an assets batch without renamed asset', async () => {
      const app = buildApp();

      const res = await request(app).post('/session/abc/assets/upload').send(assetsBody);

      expect(res.status).toBe(200);
      const saved = savedSession();
      expect(saved).toEqual({ ...stored, updatedAt: expect.any(Date) });
      expect(saved.updatedAt.getTime()).toBeGreaterThan(lastActivity.getTime());
    });

    it('saves the mappings and a fresh activity date in one save after an assets batch with a renamed asset', async () => {
      const app = buildApp();
      uploadAssetsHandler.handle.mockResolvedValueOnce({
        sessionId: 'abc',
        published: 1,
        errors: [],
        renamedAssets: { 'a.png': 'a.webp' },
      });

      const res = await request(app).post('/session/abc/assets/upload').send(assetsBody);

      expect(res.status).toBe(200);
      const saved = savedSession();
      expect(saved).toEqual({
        ...stored,
        assetPathMappings: { 'b.png': 'b.webp', 'a.png': 'a.webp' },
        updatedAt: expect.any(Date),
      });
      expect(saved.updatedAt.getTime()).toBeGreaterThan(lastActivity.getTime());
    });

    it.each<[string, Error, number]>([
      ['refused', new SessionInvalidError('closed', 'abc'), 409],
      ['for a missing session', new SessionNotFoundError('abc'), 404],
    ])('saves nothing when a notes batch is %s', async (_label, error, status) => {
      const app = buildApp();
      uploadNotesHandler.handle.mockRejectedValueOnce(error);

      const res = await request(app).post('/session/abc/notes/upload').send(notesBody);

      expect(res.status).toBe(status);
      expect(sessionRepository.save).not.toHaveBeenCalled();
    });

    it.each(['finished', 'aborted'])(
      'saves nothing when an assets batch reaches a %s session',
      async (status) => {
        const app = buildApp();
        storedWith({ status });

        const res = await request(app).post('/session/abc/assets/upload').send(assetsBody);

        expect(res.status).toBe(409);
        expect(uploadAssetsHandler.handle).not.toHaveBeenCalled();
        expect(sessionRepository.save).not.toHaveBeenCalled();
      }
    );

    it('saves nothing when an assets batch reaches a missing session', async () => {
      const app = buildApp();
      sessionRepository.findById.mockImplementation(async () => null);

      const res = await request(app).post('/session/abc/assets/upload').send(assetsBody);

      expect(res.status).toBe(404);
      expect(sessionRepository.save).not.toHaveBeenCalled();
    });

    describe('acknowledged batches', () => {
      const acknowledgements = () => ({
        recordUpload: jest.fn().mockResolvedValue(undefined),
        listUploads: jest.fn().mockResolvedValue(['notes-abc-1', 'assets-abc-2']),
      });

      it('acknowledges a processed notes batch by its uploadId', async () => {
        const acks = acknowledgements();
        const app = buildApp({ uploadAcknowledgements: acks });

        const res = await request(app)
          .post('/session/abc/notes/upload')
          .set('x-test-upload-id', 'notes-abc-1')
          .send(notesBody);

        expect(res.status).toBe(200);
        expect(acks.recordUpload).toHaveBeenCalledWith('abc', 'notes-abc-1');
      });

      it('acknowledges a processed assets batch by its uploadId', async () => {
        const acks = acknowledgements();
        const app = buildApp({ uploadAcknowledgements: acks });

        const res = await request(app)
          .post('/session/abc/assets/upload')
          .set('x-test-upload-id', 'assets-abc-2')
          .send(assetsBody);

        expect(res.status).toBe(200);
        expect(acks.recordUpload).toHaveBeenCalledWith('abc', 'assets-abc-2');
      });

      it('acknowledges nothing when the batch fails', async () => {
        const acks = acknowledgements();
        const app = buildApp({ uploadAcknowledgements: acks });
        uploadNotesHandler.handle.mockRejectedValueOnce(new Error('boom'));

        const res = await request(app)
          .post('/session/abc/notes/upload')
          .set('x-test-upload-id', 'notes-abc-1')
          .send(notesBody);

        expect(res.status).toBe(500);
        expect(acks.recordUpload).not.toHaveBeenCalled();
      });

      it('acknowledges nothing for a batch sent in one piece, which has no uploadId', async () => {
        const acks = acknowledgements();
        const app = buildApp({ uploadAcknowledgements: acks });

        const res = await request(app).post('/session/abc/notes/upload').send(notesBody);

        expect(res.status).toBe(200);
        expect(acks.recordUpload).not.toHaveBeenCalled();
      });

      it('still answers 200 when the acknowledgement cannot be written', async () => {
        const acks = acknowledgements();
        acks.recordUpload.mockRejectedValueOnce(new Error('disk full'));
        const app = buildApp({ uploadAcknowledgements: acks });

        const res = await request(app)
          .post('/session/abc/notes/upload')
          .set('x-test-upload-id', 'notes-abc-1')
          .send(notesBody);

        expect(res.status).toBe(200);
      });

      it('lists the acknowledged uploadIds of a session', async () => {
        const acks = acknowledgements();
        const app = buildApp({ uploadAcknowledgements: acks });

        const res = await request(app).get('/session/abc/uploads');

        expect(res.status).toBe(200);
        expect(res.body).toEqual({ sessionId: 'abc', uploadIds: ['notes-abc-1', 'assets-abc-2'] });
        expect(acks.listUploads).toHaveBeenCalledWith('abc');
      });

      it('answers 404 when the session does not exist', async () => {
        const acks = acknowledgements();
        const app = buildApp({ uploadAcknowledgements: acks });
        sessionRepository.findById.mockImplementation(async () => null);

        const res = await request(app).get('/session/abc/uploads');

        expect(res.status).toBe(404);
        expect(res.body).toEqual({ status: 'session_not_found' });
      });

      it('lists nothing when no acknowledgement store is wired', async () => {
        const app = buildApp();

        const res = await request(app).get('/session/abc/uploads');

        expect(res.status).toBe(200);
        expect(res.body).toEqual({ sessionId: 'abc', uploadIds: [] });
      });
    });
  });

  describe('serialization of the calls of one session', () => {
    const slow = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
    const finishBody = { notesProcessed: 1, assetsProcessed: 0 };
    const notesBody = {
      notes: [
        {
          noteId: '1',
          title: 'T',
          content: 'c',
          publishedAt: new Date().toISOString(),
          routing: { fullPath: '/t', slug: 't', path: '/t', routeBase: '/t' },
          eligibility: { isPublishable: true },
          vaultPath: 'v',
          relativePath: 'r',
          frontmatter: { tags: [], flat: {}, nested: {} },
          folderConfig: {
            id: 'f',
            vaultFolder: 'v',
            routeBase: '/t',
            vpsId: 'vps',
            sanitization: [],
          },
        },
      ],
    };

    /** A finish that stays in the handler until released, and says when it got there. */
    const holdFinish = () => {
      let release!: () => void;
      let entered!: () => void;
      const hasEntered = new Promise<void>((resolve) => (entered = resolve));
      const gate = new Promise<void>((resolve) => (release = resolve));
      finishSessionHandler.handle.mockImplementationOnce(async () => {
        entered();
        await gate;
        return { sessionId: 'abc', success: true };
      });
      return { hasEntered, release };
    };

    it('never runs two finish calls of the same session at the same time', async () => {
      const app = buildApp();
      const { hasEntered, release } = holdFinish();
      finishSessionHandler.handle.mockResolvedValueOnce({ sessionId: 'abc', success: true });

      const first = request(app)
        .post('/session/abc/finish')
        .send(finishBody)
        .then((r) => r);
      await hasEntered;
      const second = request(app)
        .post('/session/abc/finish')
        .send(finishBody)
        .then((r) => r);
      await slow(30);

      expect(finishSessionHandler.handle).toHaveBeenCalledTimes(1);

      release();
      await Promise.all([first, second]);
      expect(finishSessionHandler.handle).toHaveBeenCalledTimes(2);
    });

    it('holds a notes upload back while the same session is being finished', async () => {
      const app = buildApp();
      const { hasEntered, release } = holdFinish();

      const finish = request(app)
        .post('/session/abc/finish')
        .send(finishBody)
        .then((r) => r);
      await hasEntered;
      const upload = request(app)
        .post('/session/abc/notes/upload')
        .send(notesBody)
        .then((r) => r);
      await slow(30);

      expect(uploadNotesHandler.handle).not.toHaveBeenCalled();

      release();
      await Promise.all([finish, upload]);
      expect(uploadNotesHandler.handle).toHaveBeenCalledTimes(1);
    });

    it('holds an abort back while the same session is being finished', async () => {
      const app = buildApp();
      const { hasEntered, release } = holdFinish();

      const finish = request(app)
        .post('/session/abc/finish')
        .send(finishBody)
        .then((r) => r);
      await hasEntered;
      const abort = request(app)
        .post('/session/abc/abort')
        .send({})
        .then((r) => r);
      await slow(30);

      expect(abortSessionHandler.handle).not.toHaveBeenCalled();
      expect(stagingManager.discardSession).not.toHaveBeenCalled();

      release();
      await Promise.all([finish, abort]);
      expect(abortSessionHandler.handle).toHaveBeenCalledTimes(1);
      expect(stagingManager.discardSession).toHaveBeenCalledWith('abc');
    });

    it('does not hold back another session', async () => {
      const app = buildApp();
      const { hasEntered, release } = holdFinish();

      const finish = request(app)
        .post('/session/abc/finish')
        .send(finishBody)
        .then((r) => r);
      await hasEntered;
      const other = await request(app).post('/session/other/notes/upload').send(notesBody);

      expect(other.status).toBe(200);
      expect(finishSessionHandler.handle).toHaveBeenCalledTimes(1);

      release();
      await finish;
    });

    describe('assets uploads', () => {
      const assetsBody = {
        assets: [
          {
            fileName: 'a',
            mimeType: 'text/plain',
            contentBase64: 'YQ==',
            relativePath: 'a',
            vaultPath: 'a',
          },
        ],
      };
      const uploadAssets = (sessionId: string) =>
        request(app)
          .post(`/session/${sessionId}/assets/upload`)
          .send(assetsBody)
          .then((r) => r);
      let app: ReturnType<typeof buildApp>;

      beforeEach(() => {
        app = buildApp();
      });

      /** An assets upload that stays in the handler until released, then succeeds or fails. */
      const holdAssets = (events: string[] = [], outcome: 'resolve' | 'reject' = 'resolve') => {
        let release!: () => void;
        let entered!: () => void;
        const hasEntered = new Promise<void>((resolve) => (entered = resolve));
        const gate = new Promise<void>((resolve) => (release = resolve));
        uploadAssetsHandler.handle.mockImplementationOnce(async () => {
          events.push('start-1');
          entered();
          await gate;
          events.push('end-1');
          if (outcome === 'reject') {
            throw new Error('assets fail');
          }
          return { sessionId: 'abc', published: 1, errors: [] };
        });
        return { hasEntered, release };
      };

      it('never runs two assets uploads of the same session at the same time', async () => {
        const events: string[] = [];
        const { hasEntered, release } = holdAssets(events);
        uploadAssetsHandler.handle.mockImplementationOnce(async () => {
          events.push('start-2');
          return { sessionId: 'abc', published: 1, errors: [] };
        });

        const first = uploadAssets('abc');
        await hasEntered;
        const second = uploadAssets('abc');
        await slow(30);

        expect(uploadAssetsHandler.handle).toHaveBeenCalledTimes(1);

        release();
        const [firstRes, secondRes] = await Promise.all([first, second]);
        expect(uploadAssetsHandler.handle).toHaveBeenCalledTimes(2);
        expect(events).toEqual(['start-1', 'end-1', 'start-2']);
        expect(firstRes.status).toBe(200);
        expect(secondRes.status).toBe(200);
      }, 2000);

      it('does not hold back the assets upload of another session', async () => {
        const { hasEntered, release } = holdAssets();

        const first = uploadAssets('abc');
        await hasEntered;
        const other = await uploadAssets('other');

        expect(other.status).toBe(200);
        expect(uploadAssetsHandler.handle).toHaveBeenCalledTimes(2);

        release();
        expect((await first).status).toBe(200);
      }, 2000);

      it('releases the session after a failed assets upload', async () => {
        const { hasEntered, release } = holdAssets([], 'reject');

        const failing = uploadAssets('abc');
        await hasEntered;
        const next = uploadAssets('abc');

        release();
        const [failingRes, nextRes] = await Promise.all([failing, next]);
        expect(failingRes.status).toBe(500);
        expect(failingRes.body).toEqual({ status: 'error' });
        expect(nextRes.status).toBe(200);
        expect(uploadAssetsHandler.handle).toHaveBeenCalledTimes(2);
      }, 2000);

      it('holds a notes upload back while an assets upload of the same session runs', async () => {
        const { hasEntered, release } = holdAssets();

        const assets = uploadAssets('abc');
        await hasEntered;
        const notes = request(app)
          .post('/session/abc/notes/upload')
          .send(notesBody)
          .then((r) => r);
        await slow(30);

        expect(uploadNotesHandler.handle).not.toHaveBeenCalled();

        release();
        const [assetsRes, notesRes] = await Promise.all([assets, notes]);
        expect(assetsRes.status).toBe(200);
        expect(notesRes.status).toBe(200);
        expect(uploadNotesHandler.handle).toHaveBeenCalledTimes(1);
      }, 2000);

      it('still saves the renamed assets mappings without blocking the session', async () => {
        const renamed = {
          sessionId: 'abc',
          published: 1,
          errors: [],
          renamedAssets: { 'a.png': 'a.webp' },
        };
        uploadAssetsHandler.handle.mockResolvedValueOnce(renamed).mockResolvedValueOnce(renamed);

        const [firstRes, secondRes] = await Promise.all([uploadAssets('abc'), uploadAssets('abc')]);

        expect(firstRes.status).toBe(200);
        expect(secondRes.status).toBe(200);
        expect(sessionRepository.save).toHaveBeenCalledTimes(2);
        expect(sessionRepository.save).toHaveBeenCalledWith(
          expect.objectContaining({ assetPathMappings: { 'a.png': 'a.webp' } })
        );
      }, 2000);
    });
  });

  it('returns 500 when upload handlers throw', async () => {
    const app = buildApp();
    uploadNotesHandler.handle.mockRejectedValueOnce(new Error('notes fail'));
    const notesRes = await request(app)
      .post('/session/abc/notes/upload')
      .send({
        notes: [
          {
            noteId: '1',
            title: 'T',
            content: 'c',
            publishedAt: new Date().toISOString(),
            routing: { fullPath: '/t', slug: 't', path: '/t', routeBase: '/t' },
            eligibility: { isPublishable: true },
            vaultPath: 'v',
            relativePath: 'r',
            frontmatter: { tags: [], flat: {}, nested: {} },
            folderConfig: {
              id: 'f',
              vaultFolder: 'v',
              routeBase: '/t',
              vpsId: 'vps',
              sanitization: [],
            },
          },
        ],
      });
    expect(notesRes.status).toBe(500);

    uploadAssetsHandler.handle.mockRejectedValueOnce(new Error('assets fail'));
    const assetsRes = await request(app)
      .post('/session/abc/assets/upload')
      .send({
        assets: [
          {
            fileName: 'a',
            mimeType: 'text/plain',
            contentBase64: 'YQ==',
            relativePath: 'a',
            vaultPath: 'a',
          },
        ],
      });
    expect(assetsRes.status).toBe(500);
  });

  describe('shared session lock', () => {
    const slow = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

    it('holds an abort back while the injected lock of the same session is held', async () => {
      const sessionLocks = new KeyedMutex();
      const app = express();
      app.use(express.json());
      app.use(
        createSessionController({
          createSessionHandler,
          finishSessionHandler,
          abortSessionHandler,
          notePublicationHandler: uploadNotesHandler,
          assetPublicationHandler: uploadAssetsHandler,
          stagingManager,
          calloutRenderer,
          finalizationJobService: {},
          finalizationStreamAuth: {},
          sessionRepository,
          sessionLocks,
        } as any)
      );
      let release!: () => void;
      const held = sessionLocks.run(
        'abc',
        () => new Promise<void>((resolve) => (release = resolve))
      );

      const abort = request(app)
        .post('/session/abc/abort')
        .send({})
        .then((r) => r);
      await slow(30);

      expect(abortSessionHandler.handle).not.toHaveBeenCalled();
      expect(stagingManager.discardSession).not.toHaveBeenCalled();

      release();
      await held;
      const res = await abort;

      expect(res.status).toBe(200);
      expect(abortSessionHandler.handle).toHaveBeenCalledWith({ sessionId: 'abc' });
      expect(stagingManager.discardSession).toHaveBeenCalledWith('abc');
    });
  });

  describe('preview', () => {
    const notes = [{ vaultPath: 'a.md', frontmatter: { flat: {}, nested: {}, tags: [] } }];

    const previewApp = () => {
      const app = express();
      app.use(express.json());
      app.use(
        createSessionController({
          stagingManager: {
            loadAllProductionPages: jest
              .fn()
              .mockResolvedValue([{ route: '/b', vaultPath: 'b.md' }]),
          },
          sessionRepository,
          sessionNotesStorage: { loadAll: jest.fn().mockResolvedValue(notes) },
          finalizationStreamAuth: {},
        } as any)
      );
      return app;
    };

    it('says what the finish would change, without promoting anything', async () => {
      const res = await request(previewApp())
        .post('/session/s1/preview')
        .send({ vaultPaths: ['a.md'] });

      expect(res.status).toBe(200);
      expect(res.body.added).toEqual({ count: 1, items: ['a.md'] });
      expect(res.body.removed).toEqual({ count: 1, items: ['/b'] });
      expect(stagingManager.promoteSession).not.toHaveBeenCalled();
    });

    it('refuses a finished session and a payload without vault paths', async () => {
      sessionRepository.findById.mockResolvedValueOnce({ id: 's1', status: 'finished' });

      const finished = await request(previewApp())
        .post('/session/s1/preview')
        .send({ vaultPaths: [] });
      const invalid = await request(previewApp()).post('/session/s1/preview').send({});

      expect(finished.status).toBe(409);
      expect(invalid.status).toBe(400);
    });
  });
});
