const mockLogger = () =>
  ({
    child: jest.fn().mockReturnThis(),
    debug: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  }) as any;

const responseOk = (text: string) => ({
  isError: false,
  text,
});

const COMPLETED_JOB_JSON =
  '{"jobId":"job-1","sessionId":"s1","status":"completed","progress":100,' +
  '"result":{"promotionStats":{"notesPublished":2,"notesDeduplicated":0,"notesDeleted":0,' +
  '"assetsPublished":0,"assetsDeduplicated":0}}}';

const acceptedFinalizationJob = () => ({
  status: 202,
  headers: {},
  text: JSON.stringify({ sessionId: 's1', jobId: 'job-1', status: 'queued' }),
});

const completedFinalizationJob = () => ({
  status: 200,
  headers: {},
  text: COMPLETED_JOB_JSON,
});

const queuedJobResponse = () => responseOk('{"sessionId":"s1","jobId":"job-1","status":"queued"}');

const completedJobResponse = () => responseOk(COMPLETED_JOB_JSON);

/**
 * Reads back the interval the finalization loop announced after each
 * backpressure signal. The loop logs `nextPollInMs` precisely so its pacing is
 * observable, which lets a test assert how the client behaves under 429 rather
 * than merely that it eventually succeeds.
 */
const announcedPollDelays = (logger: { warn: jest.Mock }): number[] =>
  logger.warn.mock.calls
    .map(([, meta]) => (meta as { nextPollInMs?: number } | undefined)?.nextPollInMs)
    .filter((value): value is number => typeof value === 'number');

const STREAM_URL = 'http://api/events/session/s1/finalization?jobId=job-1';

const REALTIME = {
  transport: 'sse',
  streamUrl: '/events/session/s1/finalization?jobId=job-1',
  ticketUrl: '/api/session/s1/finalization/ticket',
};

const queuedSseJobResponse = () =>
  responseOk(
    JSON.stringify({ sessionId: 's1', jobId: 'job-1', status: 'queued', realtime: REALTIME })
  );

const ticketResponse = () =>
  responseOk(JSON.stringify({ ticket: 'tkt-1', expiresAt: '2099-01-01T00:00:00.000Z' }));

const completedPollResponse = (notesPublished: number) =>
  responseOk(
    JSON.stringify({
      jobId: 'job-1',
      sessionId: 's1',
      status: 'completed',
      progress: 100,
      result: {
        promotionStats: {
          notesPublished,
          notesDeduplicated: 0,
          notesDeleted: 0,
          assetsPublished: 0,
          assetsDeduplicated: 0,
        },
      },
    })
  );

const statsWith = (notesPublished: number, notesDeduplicated = 0) => ({
  promotionStats: {
    notesPublished,
    notesDeduplicated,
    notesDeleted: 0,
    assetsPublished: 0,
    assetsDeduplicated: 0,
  },
});

const sseEvent = (name: string, payload: unknown = {}) =>
  `event: ${name}\ndata: ${JSON.stringify(payload)}\n\n`;

/**
 * A streamed SSE response: the test pushes text chunks, ends or breaks the stream,
 * and reads back whether the client cancelled its reader.
 */
function sseStream(status = 200) {
  const encoder = new TextEncoder();
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  const cancel = jest.fn();
  const body = new ReadableStream<Uint8Array>({
    start: (c) => {
      controller = c;
    },
    cancel,
  });

  return {
    response: { ok: status >= 200 && status < 300, status, body } as unknown as Response,
    push: (...chunks: string[]) => chunks.forEach((c) => controller.enqueue(encoder.encode(c))),
    fail: () => controller.error(new Error('socket hang up')),
    cancel,
  };
}

const originalFetch = globalThis.fetch;

/**
 * Starts a finish whose server answers with realtime metadata. Handler responses are
 * consumed in order: the finish answer, the ticket answer, then any status poll.
 */
async function finishWithSse(options: {
  stream?: Response;
  fetchImpl?: jest.Mock;
  job?: unknown;
  ticket?: unknown;
  polls?: unknown[];
  onFinalizationUpdate?: jest.Mock;
  logger?: ReturnType<typeof mockLogger>;
}) {
  const requestUrlWithRetry = jest.fn().mockResolvedValue({ status: 200, headers: {}, text: '' });
  const handleResponseAsync = jest.fn();
  for (const response of [
    options.job ?? queuedSseJobResponse(),
    options.ticket ?? ticketResponse(),
    ...(options.polls ?? []),
  ]) {
    handleResponseAsync.mockResolvedValueOnce(response);
  }
  const fetchMock = options.fetchImpl ?? jest.fn().mockResolvedValue(options.stream);
  globalThis.fetch = fetchMock;
  const logger = options.logger ?? mockLogger();

  jest.doMock('obsidian', () => ({ requestUrl: jest.fn() }));
  jest.doMock('../lib/utils/request-with-retry.util', () => ({ requestUrlWithRetry }));

  const { SessionApiClient: Client } = await import('../lib/services/session-api.client');
  const client = new Client('http://api', 'k', { handleResponseAsync } as any, logger);
  const result = client.finishSession(
    's1',
    { notesProcessed: 1, assetsProcessed: 0 },
    { onFinalizationUpdate: options.onFinalizationUpdate }
  );

  return { result, requestUrlWithRetry, fetchMock, logger };
}

const fallbackReason = (logger: { warn: jest.Mock }) =>
  (
    logger.warn.mock.calls.find(
      ([message]) => message === 'SSE finalization failed, falling back to polling'
    )?.[1] as { reason?: string } | undefined
  )?.reason;

describe('SessionApiClient', () => {
  afterEach(() => {
    globalThis.fetch = originalFetch;
    jest.useRealTimers();
    jest.resetModules();
    jest.resetAllMocks();
  });

  it.each([
    ['MASS_DELETE_BLOCKED: 3 of 4 published pages would be removed', 'MassDeleteRefusedError'],
    ['disk full', 'FinalizationTerminalError'],
  ])('reports the finalization failure "%s" as %s', async (error, name) => {
    const requestUrl = jest
      .fn()
      .mockResolvedValueOnce(acceptedFinalizationJob())
      .mockResolvedValueOnce({
        status: 200,
        headers: {},
        text: JSON.stringify({ jobId: 'job-1', status: 'failed', error }),
      });
    const handler = {
      handleResponseAsync: jest.fn(async ({ response }) => responseOk(response.text)),
    };
    jest.doMock('obsidian', () => ({ requestUrl }));

    const { SessionApiClient: Client } = await import('../lib/services/session-api.client');
    const client = new Client('http://api', 'key', handler as any, mockLogger());

    await expect(
      client.finishSession('s1', { notesProcessed: 1, assetsProcessed: 0 })
    ).rejects.toMatchObject({ name, message: error });
  });

  it('sends its protocol version when starting a session', async () => {
    const requestUrl = jest.fn().mockResolvedValue({ status: 201, headers: {}, text: '{}' });
    const handler = {
      handleResponseAsync: jest
        .fn()
        .mockResolvedValue(responseOk('{"sessionId":"s1","maxBytesPerRequest":1024}')),
    };
    jest.doMock('obsidian', () => ({ requestUrl }));

    const { SessionApiClient: Client } = await import('../lib/services/session-api.client');
    const client = new Client('http://api', 'k', handler as any, mockLogger());
    await client.startSession({ notesPlanned: 1, assetsPlanned: 0, maxBytesPerRequest: 1024 });

    expect(JSON.parse(requestUrl.mock.calls[0][0].body)).toMatchObject({ protocolVersion: 1 });
  });

  it('tells the user to update the plugin when the server refuses its version', async () => {
    const requestUrl = jest.fn().mockResolvedValue({ status: 426, headers: {}, text: '{}' });
    const handler = {
      handleResponseAsync: jest
        .fn()
        .mockResolvedValue({ isError: true, httpStatus: '426 Upgrade Required', text: '{}' }),
    };
    jest.doMock('obsidian', () => ({ requestUrl }));

    const { SessionApiClient: Client } = await import('../lib/services/session-api.client');
    const { en } = await import('../i18n/locales');
    const client = new Client('http://api', 'k', handler as any, mockLogger(), en);

    await expect(
      client.startSession({ notesPlanned: 1, assetsPlanned: 0, maxBytesPerRequest: 1024 })
    ).rejects.toThrow(en.sessionErrors.pluginOutdated);
  });

  it('uses the strictest request size limit between client and server', async () => {
    const requestUrl = jest.fn().mockResolvedValue({
      status: 200,
      headers: {},
      text: JSON.stringify({ sessionId: 's1', maxBytesPerRequest: '1mb' }),
    });
    const handler = {
      handleResponseAsync: jest
        .fn()
        .mockResolvedValue(responseOk('{"sessionId":"s1","maxBytesPerRequest":"1mb"}')),
    };
    jest.doMock('obsidian', () => ({ requestUrl }));

    const { SessionApiClient: Client } = await import('../lib/services/session-api.client');
    const client = new Client('http://api', 'very-secret-api-key', handler as any, mockLogger());
    const res = await client.startSession({
      notesPlanned: 1,
      assetsPlanned: 0,
      maxBytesPerRequest: 1024,
    });

    expect(res.sessionId).toBe('s1');
    expect(res.maxBytesPerRequest).toBe(1024);
  });

  it('accepts a smaller server limit than the plugin requested', async () => {
    const requestUrl = jest.fn().mockResolvedValue({
      status: 200,
      headers: {},
      text: JSON.stringify({ sessionId: 's1', maxBytesPerRequest: 512 }),
    });
    const handler = {
      handleResponseAsync: jest
        .fn()
        .mockResolvedValue(responseOk('{"sessionId":"s1","maxBytesPerRequest":512}')),
    };
    jest.doMock('obsidian', () => ({ requestUrl }));

    const { SessionApiClient: Client } = await import('../lib/services/session-api.client');
    const client = new Client('http://api', 'k', handler as any, mockLogger());
    const res = await client.startSession({
      notesPlanned: 1,
      assetsPlanned: 0,
      maxBytesPerRequest: 1024,
    });

    expect(res.maxBytesPerRequest).toBe(512);
  });

  it('parses authoritative source note hashes keyed by vaultPath', async () => {
    const requestUrl = jest.fn().mockResolvedValue({
      status: 200,
      headers: {},
      text: JSON.stringify({
        sessionId: 's1',
        maxBytesPerRequest: 1024,
        existingSourceNoteHashesByVaultPath: {
          'notes/a.md': 'hash-a',
        },
      }),
    });
    const handler = {
      handleResponseAsync: jest
        .fn()
        .mockResolvedValue(
          responseOk(
            '{"sessionId":"s1","maxBytesPerRequest":1024,"existingSourceNoteHashesByVaultPath":{"notes/a.md":"hash-a"}}'
          )
        ),
    };
    jest.doMock('obsidian', () => ({ requestUrl }));

    const { SessionApiClient: Client } = await import('../lib/services/session-api.client');
    const client = new Client('http://api', 'k', handler as any, mockLogger());
    const res = await client.startSession({
      notesPlanned: 1,
      assetsPlanned: 0,
      maxBytesPerRequest: 1024,
    });

    expect(res.existingSourceNoteHashesByVaultPath).toEqual({
      'notes/a.md': 'hash-a',
    });
  });

  it('passes the deduplication flag when starting a session', async () => {
    const requestUrl = jest.fn().mockResolvedValue({
      status: 200,
      headers: {},
      text: JSON.stringify({ sessionId: 's1', maxBytesPerRequest: 1024 }),
    });
    const handler = {
      handleResponseAsync: jest
        .fn()
        .mockResolvedValue(responseOk('{"sessionId":"s1","maxBytesPerRequest":1024}')),
    };
    jest.doMock('obsidian', () => ({ requestUrl }));

    const { SessionApiClient: Client } = await import('../lib/services/session-api.client');
    const client = new Client('http://api', 'k', handler as any, mockLogger());
    await client.startSession({
      notesPlanned: 1,
      assetsPlanned: 0,
      maxBytesPerRequest: 1024,
      deduplicationEnabled: false,
    });

    expect(requestUrl).toHaveBeenCalledWith(
      expect.objectContaining({
        body: expect.stringContaining('"deduplicationEnabled":false'),
      })
    );
  });

  it('passes ignore rules when starting a session', async () => {
    const requestUrl = jest.fn().mockResolvedValue({
      status: 200,
      headers: {},
      text: JSON.stringify({ sessionId: 's1', maxBytesPerRequest: 1024 }),
    });
    const handler = {
      handleResponseAsync: jest
        .fn()
        .mockResolvedValue(responseOk('{"sessionId":"s1","maxBytesPerRequest":1024}')),
    };
    jest.doMock('obsidian', () => ({ requestUrl }));

    const { SessionApiClient: Client } = await import('../lib/services/session-api.client');
    const client = new Client('http://api', 'k', handler as any, mockLogger());
    await client.startSession({
      notesPlanned: 1,
      assetsPlanned: 0,
      maxBytesPerRequest: 1024,
      ignoreRules: [{ property: 'publish', ignoreIf: false } as any],
    });

    expect(requestUrl).toHaveBeenCalledWith(
      expect.objectContaining({
        body: expect.stringContaining('"ignoreRules":[{"property":"publish","ignoreIf":false}]'),
      })
    );
  });

  it.each([
    [['h1', 'h2'], '"unchangedAssetHashes":["h1","h2"]'],
    [[], '"unchangedAssetHashes":[]'],
  ])('sends the unchanged asset hashes %j in the finish body', async (hashes, expectedBody) => {
    const requestUrl = jest.fn().mockResolvedValue({
      status: 200,
      headers: {},
      text: JSON.stringify({ sessionId: 's1', success: true }),
    });
    const handler = {
      handleResponseAsync: jest
        .fn()
        .mockResolvedValue(responseOk('{"sessionId":"s1","success":true}')),
    };
    jest.doMock('obsidian', () => ({ requestUrl }));

    const { SessionApiClient: Client } = await import('../lib/services/session-api.client');
    const client = new Client('http://api', 'k', handler as any, mockLogger());
    await client.finishSession('s1', {
      notesProcessed: 1,
      assetsProcessed: 0,
      unchangedAssetHashes: hashes,
    });

    expect(requestUrl).toHaveBeenCalledWith(
      expect.objectContaining({ body: expect.stringContaining(expectedBody) })
    );
  });

  it.each([
    [['A.md', 'Dossier/B.md'], '"vaultPaths":["A.md","Dossier/B.md"]'],
    [[], '"vaultPaths":[]'],
  ])('sends the vault paths %j in the finish body', async (vaultPaths, expectedBody) => {
    const requestUrl = jest.fn().mockResolvedValue({
      status: 200,
      headers: {},
      text: JSON.stringify({ sessionId: 's1', success: true }),
    });
    const handler = {
      handleResponseAsync: jest
        .fn()
        .mockResolvedValue(responseOk('{"sessionId":"s1","success":true}')),
    };
    jest.doMock('obsidian', () => ({ requestUrl }));

    const { SessionApiClient: Client } = await import('../lib/services/session-api.client');
    const client = new Client('http://api', 'k', handler as any, mockLogger());
    await client.finishSession('s1', { notesProcessed: 1, assetsProcessed: 0, vaultPaths });

    expect(requestUrl).toHaveBeenCalledWith(
      expect.objectContaining({
        url: 'http://api/api/session/s1/finish',
        method: 'POST',
        body: expect.stringContaining(expectedBody),
      })
    );
  });

  it('reads a server limit expressed as a string', async () => {
    const requestUrl = jest.fn().mockResolvedValue({ status: 200, headers: {}, text: '' });
    const handler = {
      handleResponseAsync: jest
        .fn()
        .mockResolvedValue(responseOk('{"sessionId":"s1","maxBytesPerRequest":"2mb"}')),
    };
    jest.doMock('obsidian', () => ({ requestUrl }));

    const { SessionApiClient: Client } = await import('../lib/services/session-api.client');
    const client = new Client('http://api', 'k', handler as any, mockLogger());
    const res = await client.startSession({
      notesPlanned: 1,
      assetsPlanned: 0,
      maxBytesPerRequest: 0,
    });

    // Sans borne côté client, la limite du serveur fait foi telle quelle.
    expect(res.maxBytesPerRequest).toBe(2 * 1024 * 1024);
  });

  it('refuses a session response without a usable sessionId', async () => {
    const requestUrl = jest.fn().mockResolvedValue({ status: 200, headers: {}, text: '' });
    const handler = {
      handleResponseAsync: jest.fn().mockResolvedValue(responseOk('{"maxBytesPerRequest":1024}')),
    };
    jest.doMock('obsidian', () => ({ requestUrl }));

    const { SessionApiClient: Client } = await import('../lib/services/session-api.client');
    const client = new Client('http://api', 'k', handler as any, mockLogger());
    const start = () =>
      client.startSession({ notesPlanned: 1, assetsPlanned: 0, maxBytesPerRequest: 1024 });

    await expect(start()).rejects.toThrow('startSession failed');
    await expect(start()).rejects.toMatchObject({
      cause: expect.objectContaining({
        message: expect.stringContaining('sessionId'),
      }),
    });
  });

  it('refuses a session response whose size limit cannot be read', async () => {
    const requestUrl = jest.fn().mockResolvedValue({ status: 200, headers: {}, text: '' });
    const handler = {
      handleResponseAsync: jest
        .fn()
        .mockResolvedValue(responseOk('{"sessionId":"s1","maxBytesPerRequest":"huge"}')),
    };
    jest.doMock('obsidian', () => ({ requestUrl }));

    const { SessionApiClient: Client } = await import('../lib/services/session-api.client');
    const client = new Client('http://api', 'k', handler as any, mockLogger());
    const start = () =>
      client.startSession({ notesPlanned: 1, assetsPlanned: 0, maxBytesPerRequest: 1024 });

    await expect(start()).rejects.toThrow('startSession failed');
    await expect(start()).rejects.toMatchObject({
      cause: expect.objectContaining({
        message: expect.stringContaining('maxBytesPerRequest'),
      }),
    });
  });

  it('ignores a malformed optional field instead of failing the session', async () => {
    const requestUrl = jest.fn().mockResolvedValue({ status: 200, headers: {}, text: '' });
    const handler = {
      handleResponseAsync: jest
        .fn()
        .mockResolvedValue(
          responseOk('{"sessionId":"s1","maxBytesPerRequest":1024,"existingAssetHashes":"nope"}')
        ),
    };
    jest.doMock('obsidian', () => ({ requestUrl }));

    const logger = mockLogger();
    const { SessionApiClient: Client } = await import('../lib/services/session-api.client');
    const client = new Client('http://api', 'k', handler as any, logger);
    const res = await client.startSession({
      notesPlanned: 1,
      assetsPlanned: 0,
      maxBytesPerRequest: 1024,
    });

    expect(res.sessionId).toBe('s1');
    expect(res.existingAssetHashes).toEqual([]);
    expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining('existingAssetHashes'));
  });

  it('reads the source hashes of the images the server optimized', async () => {
    const requestUrl = jest.fn().mockResolvedValue({ status: 200, headers: {}, text: '' });
    const handler = {
      handleResponseAsync: jest
        .fn()
        .mockResolvedValue(
          responseOk(
            '{"sessionId":"s1","maxBytesPerRequest":1024,"existingSourceHashes":["h1","h2"]}'
          )
        ),
    };
    jest.doMock('obsidian', () => ({ requestUrl }));

    const { SessionApiClient: Client } = await import('../lib/services/session-api.client');
    const client = new Client('http://api', 'k', handler as any, mockLogger());
    const res = await client.startSession({
      notesPlanned: 1,
      assetsPlanned: 0,
      maxBytesPerRequest: 1024,
    });

    expect(res.existingSourceHashes).toEqual(['h1', 'h2']);
  });

  it('answers no source hash when an older server does not send them', async () => {
    const requestUrl = jest.fn().mockResolvedValue({ status: 200, headers: {}, text: '' });
    const handler = {
      handleResponseAsync: jest
        .fn()
        .mockResolvedValue(responseOk('{"sessionId":"s1","maxBytesPerRequest":1024}')),
    };
    jest.doMock('obsidian', () => ({ requestUrl }));

    const { SessionApiClient: Client } = await import('../lib/services/session-api.client');
    const client = new Client('http://api', 'k', handler as any, mockLogger());
    const res = await client.startSession({
      notesPlanned: 1,
      assetsPlanned: 0,
      maxBytesPerRequest: 1024,
    });

    expect(res.existingSourceHashes).toEqual([]);
  });

  it('ignores malformed source hashes instead of failing the session', async () => {
    const requestUrl = jest.fn().mockResolvedValue({ status: 200, headers: {}, text: '' });
    const handler = {
      handleResponseAsync: jest
        .fn()
        .mockResolvedValue(
          responseOk('{"sessionId":"s1","maxBytesPerRequest":1024,"existingSourceHashes":"nope"}')
        ),
    };
    jest.doMock('obsidian', () => ({ requestUrl }));

    const logger = mockLogger();
    const { SessionApiClient: Client } = await import('../lib/services/session-api.client');
    const client = new Client('http://api', 'k', handler as any, logger);
    const res = await client.startSession({
      notesPlanned: 1,
      assetsPlanned: 0,
      maxBytesPerRequest: 1024,
    });

    expect(res.existingSourceHashes).toEqual([]);
    expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining('existingSourceHashes'));
  });

  it('returns the skipped images that the server could not resolve', async () => {
    const handler = {
      handleResponseAsync: jest.fn().mockResolvedValue(
        responseOk(
          JSON.stringify({
            sessionId: 's1',
            publishedCount: 0,
            errors: [{ assetName: 'a.png', message: 'The skipped image no longer matches' }],
          })
        )
      ),
    };
    jest.doMock('obsidian', () => ({
      requestUrl: jest.fn().mockResolvedValue({ status: 200, headers: {}, text: '' }),
    }));

    const { SessionApiClient: Client } = await import('../lib/services/session-api.client');
    const client = new Client('http://api', 'k', handler as any, mockLogger());

    await expect(
      client.registerSkippedImages('s1', [{ relativePath: 'a.png', sourceHash: 'h' }])
    ).resolves.toEqual(['a.png']);
  });

  it.each(['', 'not json', '{"errors":"nope"}', '{"errors":[{"message":"x"}]}'])(
    'returns no unresolved image for the reply %p',
    async (body) => {
      const handler = {
        handleResponseAsync: jest.fn().mockResolvedValue(responseOk(body)),
      };
      jest.doMock('obsidian', () => ({
        requestUrl: jest.fn().mockResolvedValue({ status: 200, headers: {}, text: '' }),
      }));

      const { SessionApiClient: Client } = await import('../lib/services/session-api.client');
      const client = new Client('http://api', 'k', handler as any, mockLogger());

      await expect(
        client.registerSkippedImages('s1', [{ relativePath: 'a.png', sourceHash: 'h' }])
      ).resolves.toEqual([]);
    }
  );
  it('throws when registerSkippedImages fails', async () => {
    const requestUrl = jest.fn().mockResolvedValue({ status: 500, headers: {}, text: 'err' });
    const handler = {
      handleResponseAsync: jest.fn().mockResolvedValue({ isError: true, error: new Error('fail') }),
    };
    jest.doMock('obsidian', () => ({ requestUrl }));

    const { SessionApiClient: Client } = await import('../lib/services/session-api.client');
    const client = new Client('http://api', 'k', handler as any, mockLogger());

    await expect(
      client.registerSkippedImages('s1', [{ relativePath: 'a.png', sourceHash: 'h' }])
    ).rejects.toThrow('registerSkippedImages failed');
  });
  it('throws when uploadNotes fails', async () => {
    const requestUrl = jest.fn().mockResolvedValue({ status: 500, headers: {}, text: 'err' });
    const handler = {
      handleResponseAsync: jest.fn().mockResolvedValue({ isError: true, error: new Error('fail') }),
    };
    jest.doMock('obsidian', () => ({ requestUrl }));

    const { SessionApiClient: Client } = await import('../lib/services/session-api.client');
    const client = new Client('http://api', 'k', handler as any, mockLogger());

    // L'erreur remontée porte le message destiné à l'utilisateur ; l'erreur d'origine
    // reste accessible en `cause`, ce qui préserve le diagnostic.
    await expect(client.uploadNotes('s1', [])).rejects.toThrow('uploadNotes failed');
    await expect(client.uploadNotes('s1', [])).rejects.toMatchObject({
      cause: expect.objectContaining({ message: 'fail' }),
    });
  });

  describe('acknowledged batches of a resumed session', () => {
    const clientAnswering = async (response: unknown, logger = mockLogger()) => {
      const requestUrl = jest.fn().mockResolvedValue({ status: 200, headers: {}, text: '{}' });
      const handler = { handleResponseAsync: jest.fn().mockResolvedValue(response) };
      jest.doMock('obsidian', () => ({ requestUrl }));
      const { SessionApiClient: Client } = await import('../lib/services/session-api.client');
      return { client: new Client('http://api', 'k', handler as any, logger), requestUrl, logger };
    };

    it('reads the acknowledged uploadIds with the API key', async () => {
      const { client, requestUrl } = await clientAnswering(
        responseOk('{"sessionId":"s42","uploadIds":["notes-s42-a","assets-s42-b"]}')
      );

      await expect(client.getUploadedBatchIds('s42')).resolves.toEqual([
        'notes-s42-a',
        'assets-s42-b',
      ]);
      expect(requestUrl).toHaveBeenCalledWith(
        expect.objectContaining({
          url: 'http://api/api/session/s42/uploads',
          method: 'GET',
          headers: expect.objectContaining({ 'x-api-key': 'k' }),
        })
      );
    });

    it('ignores without error a server that does not know the route (404)', async () => {
      const { client, logger } = await clientAnswering({
        isError: true,
        error: new Error('HTTP Error 404 Not Found'),
        httpStatus: '404 Not Found',
        text: 'Cannot GET /api/session/s42/uploads',
      });

      await expect(client.getUploadedBatchIds('s42')).resolves.toEqual([]);
      expect(logger.warn).not.toHaveBeenCalled();
    });

    it('resends every batch when the acknowledgements cannot be read', async () => {
      const { client, logger } = await clientAnswering({
        isError: true,
        error: new Error('HTTP Error 500'),
        httpStatus: '500 Internal Server Error',
      });

      await expect(client.getUploadedBatchIds('s42')).resolves.toEqual([]);
      expect(logger.warn).toHaveBeenCalled();
    });

    it('resends every batch when the answer is malformed', async () => {
      const { client } = await clientAnswering(responseOk('{"uploadIds":[1]}'));

      await expect(client.getUploadedBatchIds('s42')).resolves.toEqual([]);
    });
  });

  it('uses the correct abortSession endpoint', async () => {
    const requestUrl = jest.fn().mockResolvedValue({ status: 200, headers: {}, text: '{}' });
    const handler = {
      handleResponseAsync: jest.fn().mockResolvedValue({ isError: false, text: '{}' }),
    };
    jest.doMock('obsidian', () => ({ requestUrl }));

    const { SessionApiClient: Client } = await import('../lib/services/session-api.client');
    const client = new Client('http://api', 'k', handler as any, mockLogger());
    await client.abortSession('s42');

    expect(requestUrl).toHaveBeenCalledWith(
      expect.objectContaining({ url: 'http://api/api/session/s42/abort', method: 'POST' })
    );
  });

  it('polls finalization status until completion after finish is accepted', async () => {
    const requestUrl = jest
      .fn()
      .mockResolvedValueOnce({
        status: 202,
        headers: {},
        text: JSON.stringify({ sessionId: 's1', jobId: 'job-1', status: 'queued' }),
      })
      .mockResolvedValueOnce({
        status: 200,
        headers: {},
        text: JSON.stringify({
          jobId: 'job-1',
          sessionId: 's1',
          status: 'processing',
          progress: 50,
        }),
      })
      .mockResolvedValueOnce({
        status: 200,
        headers: {},
        text: JSON.stringify({
          jobId: 'job-1',
          sessionId: 's1',
          status: 'completed',
          progress: 100,
          result: {
            promotionStats: {
              notesPublished: 1,
              notesDeduplicated: 0,
              notesDeleted: 0,
              assetsPublished: 0,
              assetsDeduplicated: 0,
            },
          },
        }),
      });
    const handler = {
      handleResponseAsync: jest
        .fn()
        .mockResolvedValueOnce({
          isError: false,
          text: '{"sessionId":"s1","jobId":"job-1","status":"queued"}',
        })
        .mockResolvedValueOnce({
          isError: false,
          text: '{"jobId":"job-1","sessionId":"s1","status":"processing","progress":50}',
        })
        .mockResolvedValueOnce({
          isError: false,
          text: '{"jobId":"job-1","sessionId":"s1","status":"completed","progress":100,"result":{"promotionStats":{"notesPublished":1,"notesDeduplicated":0,"notesDeleted":0,"assetsPublished":0,"assetsDeduplicated":0}}}',
        }),
    };
    jest.doMock('obsidian', () => ({ requestUrl }));

    const { SessionApiClient: Client } = await import('../lib/services/session-api.client');
    const client = new Client('http://api', 'k', handler as any, mockLogger());
    const result = await client.finishSession('s1', {
      notesProcessed: 1,
      assetsProcessed: 0,
    });

    expect(result.promotionStats?.notesPublished).toBe(1);
    expect(requestUrl).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ url: 'http://api/api/session/s1/status', method: 'GET' })
    );
  });

  it('keeps polling finalization status when status requests are temporarily throttled', async () => {
    jest.useFakeTimers();

    const requestUrlWithRetry = jest
      .fn()
      .mockResolvedValueOnce({
        status: 202,
        headers: {},
        text: JSON.stringify({ sessionId: 's1', jobId: 'job-1', status: 'queued' }),
      })
      .mockRejectedValueOnce(new Error('Server under load after 3 retries (429)'))
      .mockResolvedValueOnce({
        status: 200,
        headers: {},
        text: JSON.stringify({
          jobId: 'job-1',
          sessionId: 's1',
          status: 'completed',
          progress: 100,
          result: {
            promotionStats: {
              notesPublished: 2,
              notesDeduplicated: 0,
              notesDeleted: 0,
              assetsPublished: 0,
              assetsDeduplicated: 0,
            },
          },
        }),
      });
    const handler = {
      handleResponseAsync: jest
        .fn()
        .mockResolvedValueOnce({
          isError: false,
          text: '{"sessionId":"s1","jobId":"job-1","status":"queued"}',
        })
        .mockResolvedValueOnce({
          isError: false,
          text: '{"jobId":"job-1","sessionId":"s1","status":"completed","progress":100,"result":{"promotionStats":{"notesPublished":2,"notesDeduplicated":0,"notesDeleted":0,"assetsPublished":0,"assetsDeduplicated":0}}}',
        }),
    };

    jest.doMock('obsidian', () => ({ requestUrl: jest.fn() }));
    jest.doMock('../lib/utils/request-with-retry.util', () => ({
      requestUrlWithRetry,
    }));

    const { SessionApiClient: Client } = await import('../lib/services/session-api.client');
    const client = new Client('http://api', 'k', handler as any, mockLogger());

    const resultPromise = client.finishSession('s1', {
      notesProcessed: 1,
      assetsProcessed: 0,
    });

    await jest.runAllTimersAsync();
    const result = await resultPromise;

    expect(result.promotionStats?.notesPublished).toBe(2);
    expect(requestUrlWithRetry).toHaveBeenCalledTimes(3);
  });

  it('widens the poll interval on each consecutive backpressure signal, up to the ceiling', async () => {
    jest.useFakeTimers();
    const logger = mockLogger();

    const backpressure = () => new Error('Server under load after 3 retries (429)');
    const requestUrlWithRetry = jest
      .fn()
      .mockResolvedValueOnce(acceptedFinalizationJob())
      .mockRejectedValueOnce(backpressure())
      .mockRejectedValueOnce(backpressure())
      .mockRejectedValueOnce(backpressure())
      .mockRejectedValueOnce(backpressure())
      .mockRejectedValueOnce(backpressure())
      .mockRejectedValueOnce(backpressure())
      .mockResolvedValueOnce(completedFinalizationJob());
    const handler = {
      handleResponseAsync: jest
        .fn()
        .mockResolvedValueOnce(queuedJobResponse())
        .mockResolvedValueOnce(completedJobResponse()),
    };

    jest.doMock('obsidian', () => ({ requestUrl: jest.fn() }));
    jest.doMock('../lib/utils/request-with-retry.util', () => ({ requestUrlWithRetry }));

    const { SessionApiClient: Client } = await import('../lib/services/session-api.client');
    const client = new Client('http://api', 'k', handler as any, logger);

    const resultPromise = client.finishSession('s1', { notesProcessed: 1, assetsProcessed: 0 });
    await jest.runAllTimersAsync();
    await resultPromise;

    // Doubling from the 1500 ms nominal interval, then held at the 30 s ceiling.
    // The previous code slept a flat 1500 ms on every 429, so it announced nothing
    // and kept polling a server that was asking to be left alone. The last two
    // values cover the ceiling itself: without it the sequence would carry on to
    // 48000 and beyond.
    expect(announcedPollDelays(logger)).toEqual([3000, 6000, 12000, 24000, 30000, 30000]);
  });

  it('returns to the nominal poll interval once the server answers again', async () => {
    jest.useFakeTimers();
    const logger = mockLogger();

    const requestUrlWithRetry = jest
      .fn()
      .mockResolvedValueOnce(acceptedFinalizationJob())
      .mockRejectedValueOnce(new Error('Server under load after 3 retries (429)'))
      .mockResolvedValueOnce({
        status: 200,
        headers: {},
        text: JSON.stringify({ jobId: 'job-1', sessionId: 's1', status: 'running', progress: 40 }),
      })
      .mockRejectedValueOnce(new Error('Server under load after 3 retries (429)'))
      .mockResolvedValueOnce(completedFinalizationJob());
    const handler = {
      handleResponseAsync: jest
        .fn()
        .mockResolvedValueOnce(queuedJobResponse())
        .mockResolvedValueOnce({
          isError: false,
          text: '{"jobId":"job-1","sessionId":"s1","status":"running","progress":40}',
        })
        .mockResolvedValueOnce(completedJobResponse()),
    };

    jest.doMock('obsidian', () => ({ requestUrl: jest.fn() }));
    jest.doMock('../lib/utils/request-with-retry.util', () => ({ requestUrlWithRetry }));

    const { SessionApiClient: Client } = await import('../lib/services/session-api.client');
    const client = new Client('http://api', 'k', handler as any, logger);

    const resultPromise = client.finishSession('s1', { notesProcessed: 1, assetsProcessed: 0 });
    await jest.runAllTimersAsync();
    await resultPromise;

    // The server answered normally between the two 429, so the escalation starts
    // over from the nominal interval instead of carrying on: 3000 both times,
    // not 3000 then 6000.
    expect(announcedPollDelays(logger)).toEqual([3000, 3000]);
  });

  it('asks a stream ticket with the API key, then opens the stream with the ticket', async () => {
    const stream = sseStream();
    stream.push(
      sseEvent('connected', { jobId: 'job-1', sessionId: 's1', status: 'pending', progress: 0 }),
      sseEvent('status', { jobId: 'job-1', sessionId: 's1', status: 'processing', progress: 85 }),
      sseEvent('heartbeat', { timestamp: '2026-12-10T00:00:00.000Z' }),
      sseEvent('completed', {
        jobId: 'job-1',
        sessionId: 's1',
        status: 'completed',
        progress: 100,
        result: statsWith(3, 1),
      })
    );

    const { result, requestUrlWithRetry, fetchMock } = await finishWithSse({
      stream: stream.response,
    });

    await expect(result).resolves.toEqual(statsWith(3, 1));

    expect(requestUrlWithRetry).toHaveBeenCalledTimes(2);
    const [ticketRequest] = requestUrlWithRetry.mock.calls[1];
    expect(ticketRequest).toEqual(
      expect.objectContaining({
        url: 'http://api/api/session/s1/finalization/ticket',
        method: 'POST',
        headers: expect.objectContaining({ 'x-api-key': 'k' }),
      })
    );
    expect(JSON.parse(ticketRequest.body)).toEqual({ jobId: 'job-1' });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(STREAM_URL);
    expect(url).not.toContain('token=');
    expect(init.headers).toEqual(
      expect.objectContaining({ Authorization: 'Bearer tkt-1', Accept: 'text/event-stream' })
    );
    expect(init.headers).not.toHaveProperty('x-api-key');
    expect(init.credentials).toBe('omit');

    expect(stream.cancel).toHaveBeenCalledTimes(1);
  });

  it('reads events split across chunks, CRLF line ends and comment lines', async () => {
    const stream = sseStream();
    const completed = JSON.stringify({
      jobId: 'job-1',
      sessionId: 's1',
      status: 'completed',
      progress: 100,
      result: statsWith(4),
    });
    stream.push(
      ': keep-alive\r\n\r\nevent: sta',
      'tus\r\ndata: {"jobId":"job-1","sessionId":"s1","status":"processing","pro',
      'gress":40}\r',
      '\n\r\nevent: completed\ndata: ',
      completed.slice(0, 20),
      completed.slice(20),
      '\n',
      '\n'
    );
    const onFinalizationUpdate = jest.fn();

    const { result } = await finishWithSse({ stream: stream.response, onFinalizationUpdate });

    await expect(result).resolves.toEqual(statsWith(4));
    expect(onFinalizationUpdate).toHaveBeenCalledTimes(3);
    expect(onFinalizationUpdate).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ status: 'processing', progress: 40 })
    );
  });

  it('forwards backend finalization phases from SSE updates', async () => {
    const stream = sseStream();
    stream.push(
      sseEvent('connected', {
        jobId: 'job-1',
        sessionId: 's1',
        status: 'processing',
        progress: 20,
        phase: 'rebuilding_notes',
      }),
      sseEvent('status', {
        jobId: 'job-1',
        sessionId: 's1',
        status: 'processing',
        progress: 45,
        phase: 'rendering_html',
      }),
      sseEvent('completed', {
        jobId: 'job-1',
        sessionId: 's1',
        status: 'completed',
        progress: 100,
        phase: 'completed',
        result: statsWith(3),
      })
    );
    const onFinalizationUpdate = jest.fn();

    const { result } = await finishWithSse({ stream: stream.response, onFinalizationUpdate });

    await expect(result).resolves.toEqual(statsWith(3));

    expect(onFinalizationUpdate).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ phase: 'queued', progress: 0 })
    );
    expect(onFinalizationUpdate).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ phase: 'rebuilding_notes', progress: 20 })
    );
    expect(onFinalizationUpdate).toHaveBeenNthCalledWith(
      3,
      expect.objectContaining({ phase: 'rendering_html', progress: 45 })
    );
    expect(onFinalizationUpdate).toHaveBeenNthCalledWith(
      4,
      expect.objectContaining({ phase: 'completed', progress: 100 })
    );
  });

  it('rejects when SSE emits failed, without polling, and closes the reader', async () => {
    const stream = sseStream();
    stream.push(
      sseEvent('failed', {
        jobId: 'job-1',
        sessionId: 's1',
        status: 'failed',
        progress: 100,
        error: 'finalization exploded',
      })
    );

    const { result, requestUrlWithRetry } = await finishWithSse({ stream: stream.response });

    await expect(result).rejects.toThrow('finalization exploded');
    expect(requestUrlWithRetry).toHaveBeenCalledTimes(2);
    expect(stream.cancel).toHaveBeenCalledTimes(1);
  });

  describe('files refused by an assets upload', () => {
    const uploading = async (response: unknown) => {
      jest.doMock('obsidian', () => ({ requestUrl: jest.fn().mockResolvedValue({}) }));
      const { SessionApiClient: Client } = await import('../lib/services/session-api.client');
      const handler = { handleResponseAsync: jest.fn().mockResolvedValue(response) };
      const client = new Client('http://api', 'k', handler as any, mockLogger());
      return client.uploadAssetChunk('s1', { metadata: { chunkIndex: 0 } } as any);
    };

    it('returns the files that the server names, and nothing else', async () => {
      const errors = [{ assetName: 'a.png', message: 'refused' }, { assetName: 1 }, null];

      await expect(uploading(responseOk(JSON.stringify({ errors })))).resolves.toEqual([
        { assetName: 'a.png', message: 'refused' },
      ]);
    });

    it('returns no file for a body that is not the expected JSON', async () => {
      await expect(uploading(responseOk('accepted'))).resolves.toEqual([]);
    });
  });

  describe('stale base revision', () => {
    const STALE_ERROR =
      'STALE_BASE_REVISION: Session s1 was opened on content revision r1 but production is now at r2; publish again';

    const finishWithPolledFailure = async (error: string) => {
      const failedJob = JSON.stringify({
        jobId: 'job-1',
        sessionId: 's1',
        status: 'failed',
        progress: 100,
        error,
      });
      const requestUrl = jest
        .fn()
        .mockResolvedValueOnce({ status: 202, headers: {}, text: '' })
        .mockResolvedValueOnce({ status: 200, headers: {}, text: failedJob });
      const handler = {
        handleResponseAsync: jest
          .fn()
          .mockResolvedValueOnce(queuedJobResponse())
          .mockResolvedValueOnce(responseOk(failedJob)),
      };
      jest.doMock('obsidian', () => ({ requestUrl }));

      const { SessionApiClient: Client } = await import('../lib/services/session-api.client');
      const { fr } = await import('../i18n/locales');
      const client = new Client('http://api', 'k', handler as any, mockLogger(), fr);
      return client.finishSession('s1', { notesProcessed: 1, assetsProcessed: 0 });
    };

    it('shows a dedicated republish message when polling reports STALE_BASE_REVISION', async () => {
      await expect(finishWithPolledFailure(STALE_ERROR)).rejects.toThrow(
        'Le site a été publié entre-temps : publiez à nouveau.'
      );
    });

    it('keeps the server message for other finalization failures', async () => {
      await expect(finishWithPolledFailure('finalization exploded')).rejects.toThrow(
        'finalization exploded'
      );
    });

    it('shows the dedicated message when SSE reports STALE_BASE_REVISION', async () => {
      const stream = sseStream();
      stream.push(
        sseEvent('failed', {
          jobId: 'job-1',
          sessionId: 's1',
          status: 'failed',
          progress: 100,
          error: STALE_ERROR,
        })
      );

      const { result } = await finishWithSse({ stream: stream.response });

      await expect(result).rejects.toThrow(
        'The site was published in the meantime: publish again.'
      );
    });
  });

  it('falls back to polling when the stream breaks before any event', async () => {
    const stream = sseStream();
    stream.fail();

    const { result, requestUrlWithRetry, logger } = await finishWithSse({
      stream: stream.response,
      polls: [completedPollResponse(7)],
    });

    await expect(result).resolves.toEqual(statsWith(7));
    expect(requestUrlWithRetry).toHaveBeenCalledTimes(3);
    expect(requestUrlWithRetry.mock.calls[2][0]).toEqual(
      expect.objectContaining({ url: 'http://api/api/session/s1/status', method: 'GET' })
    );
    expect(fallbackReason(logger)).toBe('connection_error');
  });

  it('falls back to polling when SSE disconnects after the stream was connected', async () => {
    const stream = sseStream();
    stream.push(
      sseEvent('connected', { jobId: 'job-1', sessionId: 's1', status: 'processing', progress: 20 })
    );

    const onFinalizationUpdate = jest.fn();

    const { result, requestUrlWithRetry, logger } = await finishWithSse({
      stream: stream.response,
      polls: [completedPollResponse(9)],
      onFinalizationUpdate,
    });
    // Erroring a stream drops its queued chunks: break it only once `connected` was read.
    for (let attempt = 0; attempt < 20 && onFinalizationUpdate.mock.calls.length < 2; attempt++) {
      await new Promise((resolve) => setImmediate(resolve));
    }
    expect(onFinalizationUpdate).toHaveBeenCalledTimes(2);
    stream.fail();

    await expect(result).resolves.toEqual(statsWith(9));
    expect(requestUrlWithRetry).toHaveBeenCalledTimes(3);
    expect(fallbackReason(logger)).toBe('network_error');
  });

  it('falls back to polling when SSE emits malformed payloads, and closes the reader', async () => {
    const stream = sseStream();
    stream.push(
      sseEvent('connected', {
        jobId: 'job-1',
        sessionId: 's1',
        status: 'processing',
        progress: 10,
      }),
      'event: status\ndata: {bad-json\n\n'
    );

    const { result, requestUrlWithRetry, logger } = await finishWithSse({
      stream: stream.response,
      polls: [completedPollResponse(10)],
    });

    await expect(result).resolves.toEqual(statsWith(10));
    expect(requestUrlWithRetry).toHaveBeenCalledTimes(3);
    expect(fallbackReason(logger)).toBe('invalid_payload');
    expect(stream.cancel).toHaveBeenCalledTimes(1);
  });

  it('falls back to polling when SSE stalls without a terminal event, and cancels the reader', async () => {
    jest.useFakeTimers();
    const stream = sseStream();
    stream.push(
      sseEvent('connected', { jobId: 'job-1', sessionId: 's1', status: 'processing', progress: 30 })
    );
    const onFinalizationUpdate = jest.fn();

    const { result, requestUrlWithRetry, logger } = await finishWithSse({
      stream: stream.response,
      polls: [completedPollResponse(12)],
      onFinalizationUpdate,
    });
    for (let attempt = 0; attempt < 20 && onFinalizationUpdate.mock.calls.length < 2; attempt++) {
      await jest.advanceTimersByTimeAsync(0);
    }
    expect(onFinalizationUpdate).toHaveBeenCalledTimes(2);

    await jest.advanceTimersByTimeAsync(45000);

    await expect(result).resolves.toEqual(statsWith(12));
    expect(requestUrlWithRetry).toHaveBeenCalledTimes(3);
    expect(fallbackReason(logger)).toBe('timeout');
    expect(stream.cancel).toHaveBeenCalledTimes(1);
  });

  it('aborts the stream request and polls when the connection is not established in time', async () => {
    jest.useFakeTimers();
    let signal: AbortSignal | undefined;
    const fetchImpl = jest.fn(
      (_url: string, init: RequestInit) =>
        new Promise((_resolve, reject) => {
          signal = init.signal ?? undefined;
          signal?.addEventListener('abort', () => reject(new Error('aborted')));
        })
    );

    const { result, requestUrlWithRetry, logger } = await finishWithSse({
      fetchImpl,
      polls: [completedPollResponse(14)],
    });
    await jest.advanceTimersByTimeAsync(10000);

    await expect(result).resolves.toEqual(statsWith(14));
    expect(signal?.aborted).toBe(true);
    expect(requestUrlWithRetry).toHaveBeenCalledTimes(3);
    expect(fallbackReason(logger)).toBe('timeout');
  });

  it('falls back to polling without opening the stream when the ticket request fails', async () => {
    const { result, requestUrlWithRetry, fetchMock, logger } = await finishWithSse({
      ticket: { isError: true, httpStatus: '404 Not Found', text: '', error: new Error('404') },
      polls: [completedPollResponse(15)],
    });

    await expect(result).resolves.toEqual(statsWith(15));
    expect(fetchMock).not.toHaveBeenCalled();
    expect(requestUrlWithRetry).toHaveBeenCalledTimes(3);
    expect(fallbackReason(logger)).toBe('connection_error');
  });

  it('asks again for a ticket the loaded server has shed', async () => {
    const { result, fetchMock } = await finishWithSse({
      ticket: { isError: true, httpStatus: '429 Too Many Requests', text: '' },
      polls: [ticketResponse(), completedPollResponse(17)],
      stream: { ok: false, status: 503, body: null } as unknown as Response,
    });

    await expect(result).resolves.toEqual(statsWith(17));
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('falls back to polling when the server grants no ticket', async () => {
    const { result, fetchMock, logger } = await finishWithSse({
      ticket: responseOk('{}'),
      polls: [completedPollResponse(16)],
    });

    await expect(result).resolves.toEqual(statsWith(16));
    expect(fetchMock).not.toHaveBeenCalled();
    expect(fallbackReason(logger)).toBe('invalid_metadata');
  });

  it('polls without opening the stream against a server that still grants a query token', async () => {
    const realtime = {
      transport: 'sse',
      streamUrl: REALTIME.streamUrl,
      token: 'signed-token',
      expiresAt: '2099-01-01T00:00:00.000Z',
    };
    const { result, fetchMock, requestUrlWithRetry, logger } = await finishWithSse({
      job: responseOk(
        JSON.stringify({ sessionId: 's1', jobId: 'job-1', status: 'queued', realtime })
      ),
      // No ticket is requested, so the second response is the status poll.
      ticket: completedPollResponse(18),
    });

    await expect(result).resolves.toEqual(statsWith(18));
    expect(fetchMock).not.toHaveBeenCalled();
    expect(requestUrlWithRetry).toHaveBeenCalledTimes(2);
    expect(fallbackReason(logger)).toBe('invalid_metadata');
  });

  it('falls back to polling when the stream refuses the ticket (401)', async () => {
    const stream = sseStream(401);

    const { result, requestUrlWithRetry, logger } = await finishWithSse({
      stream: stream.response,
      polls: [completedPollResponse(17)],
    });

    await expect(result).resolves.toEqual(statsWith(17));
    expect(requestUrlWithRetry).toHaveBeenCalledTimes(3);
    expect(fallbackReason(logger)).toBe('auth_expired');
    expect(stream.cancel).toHaveBeenCalledTimes(1);
  });

  it('uses polling only when realtime metadata is absent', async () => {
    const requestUrlWithRetry = jest
      .fn()
      .mockResolvedValueOnce({
        status: 202,
        headers: {},
        text: JSON.stringify({ sessionId: 's1', jobId: 'job-1', status: 'queued' }),
      })
      .mockResolvedValueOnce({
        status: 200,
        headers: {},
        text: JSON.stringify({
          jobId: 'job-1',
          sessionId: 's1',
          status: 'completed',
          progress: 100,
          result: {
            promotionStats: {
              notesPublished: 11,
              notesDeduplicated: 0,
              notesDeleted: 0,
              assetsPublished: 0,
              assetsDeduplicated: 0,
            },
          },
        }),
      });
    const handler = {
      handleResponseAsync: jest
        .fn()
        .mockResolvedValueOnce(responseOk('{"sessionId":"s1","jobId":"job-1","status":"queued"}'))
        .mockResolvedValueOnce(
          responseOk(
            '{"jobId":"job-1","sessionId":"s1","status":"completed","progress":100,"result":{"promotionStats":{"notesPublished":11,"notesDeduplicated":0,"notesDeleted":0,"assetsPublished":0,"assetsDeduplicated":0}}}'
          )
        ),
    };
    const fetchMock = jest.fn();
    globalThis.fetch = fetchMock;

    jest.doMock('obsidian', () => ({ requestUrl: jest.fn() }));
    jest.doMock('../lib/utils/request-with-retry.util', () => ({
      requestUrlWithRetry,
    }));

    const { SessionApiClient: Client } = await import('../lib/services/session-api.client');
    const client = new Client('http://api', 'k', handler as any, mockLogger());

    await expect(
      client.finishSession('s1', {
        notesProcessed: 1,
        assetsProcessed: 0,
      })
    ).resolves.toEqual({
      promotionStats: {
        notesPublished: 11,
        notesDeduplicated: 0,
        notesDeleted: 0,
        assetsPublished: 0,
        assetsDeduplicated: 0,
      },
    });

    expect(fetchMock).not.toHaveBeenCalled();
    expect(requestUrlWithRetry).toHaveBeenCalledTimes(2);
  });

  it('forwards backend phases through the polling fallback', async () => {
    const requestUrlWithRetry = jest
      .fn()
      .mockResolvedValueOnce({
        status: 202,
        headers: {},
        text: JSON.stringify({ sessionId: 's1', jobId: 'job-1', status: 'queued' }),
      })
      .mockResolvedValueOnce({
        status: 200,
        headers: {},
        text: JSON.stringify({
          jobId: 'job-1',
          sessionId: 's1',
          status: 'processing',
          progress: 85,
          phase: 'rebuilding_indexes',
        }),
      })
      .mockResolvedValueOnce({
        status: 200,
        headers: {},
        text: JSON.stringify({
          jobId: 'job-1',
          sessionId: 's1',
          status: 'completed',
          progress: 100,
          phase: 'completed',
          result: {
            promotionStats: {
              notesPublished: 11,
              notesDeduplicated: 0,
              notesDeleted: 0,
              assetsPublished: 0,
              assetsDeduplicated: 0,
            },
          },
        }),
      });
    const handler = {
      handleResponseAsync: jest
        .fn()
        .mockResolvedValueOnce(responseOk('{"sessionId":"s1","jobId":"job-1","status":"queued"}'))
        .mockResolvedValueOnce(
          responseOk(
            '{"jobId":"job-1","sessionId":"s1","status":"processing","progress":85,"phase":"rebuilding_indexes"}'
          )
        )
        .mockResolvedValueOnce(
          responseOk(
            '{"jobId":"job-1","sessionId":"s1","status":"completed","progress":100,"phase":"completed","result":{"promotionStats":{"notesPublished":11,"notesDeduplicated":0,"notesDeleted":0,"assetsPublished":0,"assetsDeduplicated":0}}}'
          )
        ),
    };
    const onFinalizationUpdate = jest.fn();

    jest.doMock('obsidian', () => ({ requestUrl: jest.fn() }));
    jest.doMock('../lib/utils/request-with-retry.util', () => ({
      requestUrlWithRetry,
    }));

    const { SessionApiClient: Client } = await import('../lib/services/session-api.client');
    const client = new Client('http://api', 'k', handler as any, mockLogger());

    await expect(
      client.finishSession(
        's1',
        {
          notesProcessed: 1,
          assetsProcessed: 0,
        },
        { onFinalizationUpdate }
      )
    ).resolves.toEqual({
      promotionStats: {
        notesPublished: 11,
        notesDeduplicated: 0,
        notesDeleted: 0,
        assetsPublished: 0,
        assetsDeduplicated: 0,
      },
    });

    expect(onFinalizationUpdate).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ phase: 'queued', progress: 0 })
    );
    expect(onFinalizationUpdate).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ phase: 'rebuilding_indexes', progress: 85 })
    );
    expect(onFinalizationUpdate).toHaveBeenNthCalledWith(
      3,
      expect.objectContaining({ phase: 'completed', progress: 100 })
    );
  });

  it('ignores events after the terminal one', async () => {
    const stream = sseStream();
    stream.push(
      sseEvent('completed', {
        jobId: 'job-1',
        sessionId: 's1',
        status: 'completed',
        progress: 100,
        result: statsWith(13),
      }) +
        sseEvent('failed', {
          jobId: 'job-1',
          sessionId: 's1',
          status: 'failed',
          progress: 100,
          error: 'ignored',
        })
    );

    const { result } = await finishWithSse({ stream: stream.response });

    await expect(result).resolves.toEqual(statsWith(13));
    expect(stream.cancel).toHaveBeenCalledTimes(1);
  });
});
