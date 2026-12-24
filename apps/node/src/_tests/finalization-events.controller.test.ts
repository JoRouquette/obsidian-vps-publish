import { createServer, type Server } from 'node:http';

import { type LoggerPort } from '@core-domain';
import express from 'express';
import request from 'supertest';

import {
  createFinalizationEventsController,
  finalizationStreamPreflight,
} from '../infra/http/express/controllers/finalization-events.controller';
import { FinalizationStreamTicketService } from '../infra/http/express/finalization-stream-ticket.service';
import { FinalizationStreamTokenService } from '../infra/http/express/finalization-stream-token.service';
import { createCorsMiddleware } from '../infra/http/express/middleware/cors.middleware';
import { type FinalizationJob } from '../infra/sessions/session-finalization-job.service';

const STREAM_PATH = '/events/session/session-1/finalization';
const FIFTEEN_MINUTES_MS = 15 * 60 * 1000;

type ParsedSseEvent = {
  event: string;
  data: unknown;
};

class FakeFinalizationJobService {
  private currentJob: FinalizationJob;
  private readonly listeners = new Map<string, Set<(job: FinalizationJob) => void>>();

  constructor(job: FinalizationJob) {
    this.currentJob = job;
  }

  getJobStatus(jobId: string): FinalizationJob | undefined {
    return this.currentJob.jobId === jobId ? this.currentJob : undefined;
  }

  subscribe(jobId: string, listener: (job: FinalizationJob) => void): () => void {
    const jobListeners = this.listeners.get(jobId) ?? new Set<(job: FinalizationJob) => void>();
    jobListeners.add(listener);
    this.listeners.set(jobId, jobListeners);

    return () => {
      const current = this.listeners.get(jobId);
      current?.delete(listener);
      if (current && current.size === 0) {
        this.listeners.delete(jobId);
      }
    };
  }

  emit(job: FinalizationJob): void {
    this.currentJob = job;
    for (const listener of this.listeners.get(job.jobId) ?? []) {
      listener(job);
    }
  }

  getListenerCount(jobId: string): number {
    return this.listeners.get(jobId)?.size ?? 0;
  }
}

function createLogger(): jest.Mocked<LoggerPort> {
  const logger = {
    child: jest.fn(),
    debug: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  } as unknown as jest.Mocked<LoggerPort>;
  logger.child.mockReturnValue(logger);
  return logger;
}

describe('finalizationEventsController', () => {
  const baseJob: FinalizationJob = {
    jobId: 'job-1',
    sessionId: 'session-1',
    status: 'processing',
    progress: 25,
    phase: 'rebuilding_notes',
    createdAt: new Date('2026-03-25T09:00:00.000Z'),
    startedAt: new Date('2026-03-25T09:00:05.000Z'),
  };

  let app: express.Express;
  let server: Server | undefined;
  let baseUrl: string;
  let jobService: FakeFinalizationJobService;
  let tickets: FinalizationStreamTicketService;
  let legacyTokens: FinalizationStreamTokenService;
  let logger: jest.Mocked<LoggerPort>;

  // Mirrors what `createApp` mounts: the stream preflight, the global CORS
  // middleware with no configured origin — the state a fresh deployment starts
  // from — then the events router. Composing them is what exercises their
  // interaction.
  async function startServer({ legacyStreamToken = false } = {}) {
    app = express();
    app.use(finalizationStreamPreflight);
    app.use(createCorsMiddleware([]));
    app.use(
      createFinalizationEventsController(
        jobService as any,
        { tickets, legacyTokens: legacyStreamToken ? legacyTokens : undefined },
        logger
      )
    );
    server = createServer(app);

    await new Promise<void>((resolve) => {
      server!.listen(0, '127.0.0.1', () => resolve());
    });

    const address = server.address();
    if (!address || typeof address === 'string') {
      throw new Error('Failed to resolve test server address');
    }

    baseUrl = `http://127.0.0.1:${address.port}`;
  }

  beforeEach(async () => {
    jobService = new FakeFinalizationJobService({ ...baseJob });
    tickets = new FinalizationStreamTicketService();
    legacyTokens = new FinalizationStreamTokenService('test-secret', FIFTEEN_MINUTES_MS);
    logger = createLogger();
    await startServer();
  });

  afterEach(async () => {
    jest.useRealTimers();
    jest.restoreAllMocks();
    if (server?.listening) {
      server.closeAllConnections();
      await new Promise<void>((resolve, reject) => {
        server!.close((error) => {
          if (error) reject(error);
          else resolve();
        });
      });
    }
  });

  const ticketFor = (sessionId = 'session-1', jobId = 'job-1') =>
    tickets.issue(sessionId, jobId).ticket;

  describe('ticket in the Authorization header', () => {
    it('streams an initial snapshot immediately for a valid ticket', async () => {
      const stream = await openSseStream(baseUrl, { ticket: ticketFor() });

      const events = await collectEventsUntil(stream.reader, (items) =>
        items.some((item) => item.event === 'connected')
      );

      expect(stream.response.status).toBe(200);
      expect(stream.response.headers.get('content-type')).toContain('text/event-stream');
      expect(stream.response.headers.get('cache-control')).toContain('no-store');
      expect(events[0]).toMatchObject({
        event: 'connected',
        data: expect.objectContaining({
          jobId: 'job-1',
          sessionId: 'session-1',
          status: 'processing',
          progress: 25,
          phase: 'rebuilding_notes',
        }),
      });

      stream.abortController.abort();
    });

    it('refuses a ticket used a second time', async () => {
      const ticket = ticketFor();
      const first = await openSseStream(baseUrl, { ticket });
      expect(first.response.status).toBe(200);
      first.abortController.abort();

      const res = await request(app)
        .get(STREAM_PATH)
        .query({ jobId: 'job-1' })
        .set('Authorization', `Bearer ${ticket}`)
        .set('Accept', 'text/event-stream');

      expect(res.status).toBe(401);
      expect(res.body).toEqual({ error: 'invalid' });
    });

    it('refuses a ticket presented more than 30 s after it was issued', async () => {
      // Frozen while issuing: one millisecond later and the ticket would not be expired yet.
      const issuedAt = Date.now();
      const clock = jest.spyOn(Date, 'now').mockReturnValue(issuedAt);
      const ticket = ticketFor();
      clock.mockReturnValue(issuedAt + 30_000);

      const res = await request(app)
        .get(STREAM_PATH)
        .query({ jobId: 'job-1' })
        .set('Authorization', `Bearer ${ticket}`)
        .set('Accept', 'text/event-stream');

      expect(res.status).toBe(401);
      expect(res.body).toEqual({ error: 'expired' });
    });

    it.each([
      ['another session', 'session-2', 'job-1'],
      ['another job', 'session-1', 'job-2'],
    ])('refuses a ticket issued for %s', async (_label, sessionId, jobId) => {
      const res = await request(app)
        .get(STREAM_PATH)
        .query({ jobId: 'job-1' })
        .set('Authorization', `Bearer ${ticketFor(sessionId, jobId)}`)
        .set('Accept', 'text/event-stream');

      expect(res.status).toBe(401);
      expect(res.body).toEqual({ error: 'scope_mismatch' });
    });

    it('refuses a request without any credential', async () => {
      const res = await request(app)
        .get(STREAM_PATH)
        .query({ jobId: 'job-1' })
        .set('Accept', 'text/event-stream');

      expect(res.status).toBe(401);
      expect(res.body).toEqual({ error: 'missing' });
    });
  });

  describe('legacy token in the query (ADMIN_LEGACY_STREAM_TOKEN)', () => {
    it('refuses a valid signed token with 401 by default', async () => {
      const { token } = legacyTokens.createToken('session-1', 'job-1');

      const res = await request(app)
        .get(STREAM_PATH)
        .query({ jobId: 'job-1', token })
        .set('Accept', 'text/event-stream');

      expect(res.status).toBe(401);
      expect(res.body).toEqual({ error: 'legacy_token_disabled' });
    });

    it('serves a valid signed token when enabled, and logs a warning', async () => {
      server!.close();
      await startServer({ legacyStreamToken: true });
      const { token } = legacyTokens.createToken('session-1', 'job-1');

      const stream = await openSseStream(baseUrl, { legacyToken: token });
      const events = await collectEventsUntil(stream.reader, (items) =>
        items.some((item) => item.event === 'connected')
      );

      expect(stream.response.status).toBe(200);
      expect(events[0].event).toBe('connected');
      expect(logger.warn).toHaveBeenCalledWith(
        expect.stringContaining('ADMIN_LEGACY_STREAM_TOKEN'),
        expect.objectContaining({ sessionId: 'session-1', jobId: 'job-1' })
      );

      stream.abortController.abort();
    });

    it.each([
      ['an expired token', -1, 410, 'expired'],
      ['a token for another job', FIFTEEN_MINUTES_MS, 403, 'scope_mismatch'],
    ])(
      'still answers %s as before when enabled',
      async (_label, ttlMs, expectedStatus, expectedError) => {
        server!.close();
        await startServer({ legacyStreamToken: true });
        const { token } = new FinalizationStreamTokenService('test-secret', ttlMs).createToken(
          'session-1',
          expectedError === 'scope_mismatch' ? 'job-2' : 'job-1'
        );

        const res = await request(app)
          .get(STREAM_PATH)
          .query({ jobId: 'job-1', token })
          .set('Accept', 'text/event-stream');

        expect(res.status).toBe(expectedStatus);
        expect(res.body).toEqual({ error: expectedError });
      }
    );
  });

  describe('CORS', () => {
    // The symptom users actually hit: the browser blocked the stream because
    // this route answered without an allow-origin header. Everything else the plugin
    // calls goes through Obsidian's `requestUrl`, which bypasses CORS, so this route
    // is the only one where it shows.
    it('lets the Obsidian desktop origin read the stream with no origin configured', async () => {
      const stream = await openSseStream(baseUrl, {
        ticket: ticketFor(),
        origin: 'app://obsidian.md',
      });

      expect(stream.response.status).toBe(200);
      expect(stream.response.headers.get('access-control-allow-origin')).toBe('app://obsidian.md');
      expect(stream.response.headers.get('access-control-allow-credentials')).toBeNull();
      // A single header each, despite both middlewares running: `res.set` replaces
      // and `res.vary` deduplicates.
      expect(stream.response.headers.get('vary')).toBe('Origin');

      stream.abortController.abort();
    });

    // A fetch carrying `Authorization` is preceded by a preflight, which the
    // global middleware answers before routing with neither the Obsidian origin
    // nor that header: the browser would never send the stream request.
    it('answers the preflight of the Obsidian origin for this route', async () => {
      const res = await request(app)
        .options(STREAM_PATH)
        .set('Origin', 'app://obsidian.md')
        .set('Access-Control-Request-Method', 'GET')
        .set('Access-Control-Request-Headers', 'authorization');

      expect(res.status).toBe(204);
      expect(res.headers['access-control-allow-origin']).toBe('app://obsidian.md');
      expect(res.headers['access-control-allow-headers']).toMatch(/\bauthorization\b/i);
      expect(res.headers['access-control-allow-methods']).toBe('GET');
      expect(res.headers['access-control-allow-credentials']).toBeUndefined();
      expect(res.headers['vary']).toContain('Origin');
    });

    it('leaves the preflight of any other origin to the global middleware', async () => {
      const res = await request(app)
        .options(STREAM_PATH)
        .set('Origin', 'https://evil.dev')
        .set('Access-Control-Request-Method', 'GET')
        .set('Access-Control-Request-Headers', 'authorization');

      expect(res.headers['access-control-allow-origin']).toBeUndefined();
      expect(res.headers['access-control-allow-headers']).toBe('Content-Type, x-api-key');
    });

    it('leaves the preflight of the Obsidian origin on other routes to the global middleware', async () => {
      const res = await request(app)
        .options('/api/session/start')
        .set('Origin', 'app://obsidian.md')
        .set('Access-Control-Request-Method', 'POST');

      expect(res.headers['access-control-allow-origin']).toBeUndefined();
    });

    // What the route-scoped mounting buys, and the only part of it a refactoring
    // could silently undo: the allowance runs before the handler's own error
    // replies. Move the call inside the handler "for clarity" and a rejected ticket
    // comes back to the plugin as an opaque network error instead of a readable 401.
    it('still allows the origin to read the error for a rejected ticket', async () => {
      const res = await request(app)
        .get(STREAM_PATH)
        .query({ jobId: 'job-1' })
        .set('Authorization', 'Bearer not-a-ticket')
        .set('Origin', 'app://obsidian.md')
        .set('Accept', 'text/event-stream');

      expect(res.status).toBe(401);
      expect(res.headers['access-control-allow-origin']).toBe('app://obsidian.md');
    });

    it('still allows the origin to read the error when jobId is missing', async () => {
      const res = await request(app)
        .get(STREAM_PATH)
        .set('Origin', 'app://obsidian.md')
        .set('Accept', 'text/event-stream');

      expect(res.status).toBe(400);
      expect(res.headers['access-control-allow-origin']).toBe('app://obsidian.md');
    });

    it('answers a rejected origin without an allow-origin header', async () => {
      const stream = await openSseStream(baseUrl, {
        ticket: ticketFor(),
        origin: 'https://evil.dev',
      });

      expect(stream.response.headers.get('access-control-allow-origin')).toBeNull();
      expect(stream.response.headers.get('vary')).toContain('Origin');

      stream.abortController.abort();
    });
  });

  it('emits status progression events', async () => {
    const stream = await openSseStream(baseUrl, { ticket: ticketFor() });

    await collectEventsUntil(stream.reader, (items) =>
      items.some((item) => item.event === 'connected')
    );

    jobService.emit({
      ...baseJob,
      progress: 80,
      status: 'processing',
      phase: 'rebuilding_indexes',
    });

    const events = await collectEventsUntil(stream.reader, (items) =>
      items.some((item) => item.event === 'status')
    );

    expect(events.find((item) => item.event === 'status')).toMatchObject({
      data: expect.objectContaining({
        status: 'processing',
        progress: 80,
        phase: 'rebuilding_indexes',
      }),
    });

    stream.abortController.abort();
  });

  it('emits a completed event and cleans up its listener', async () => {
    const stream = await openSseStream(baseUrl, { ticket: ticketFor() });

    await waitFor(() => jobService.getListenerCount('job-1') === 1);

    jobService.emit({
      ...baseJob,
      status: 'completed',
      progress: 100,
      phase: 'completed',
      completedAt: new Date('2026-03-25T09:02:00.000Z'),
      result: {
        notesProcessed: 3,
        assetsProcessed: 1,
        promotionStats: {
          notesPublished: 3,
          notesDeduplicated: 0,
          notesDeleted: 0,
          assetsPublished: 1,
          assetsDeduplicated: 0,
        },
        contentRevision: 'rev-1',
      },
    });

    const events = await collectEventsUntil(stream.reader, (items) =>
      items.some((item) => item.event === 'completed')
    );

    expect(events.find((item) => item.event === 'completed')).toMatchObject({
      data: expect.objectContaining({
        status: 'completed',
        progress: 100,
        phase: 'completed',
        result: expect.objectContaining({
          contentRevision: 'rev-1',
        }),
      }),
    });

    await waitFor(() => jobService.getListenerCount('job-1') === 0);
  });

  it('emits a failed event', async () => {
    const stream = await openSseStream(baseUrl, { ticket: ticketFor() });

    await collectEventsUntil(stream.reader, (items) =>
      items.some((item) => item.event === 'connected')
    );

    jobService.emit({
      ...baseJob,
      status: 'failed',
      progress: 90,
      phase: 'failed',
      completedAt: new Date('2026-03-25T09:03:00.000Z'),
      error: 'boom',
    });

    const events = await collectEventsUntil(stream.reader, (items) =>
      items.some((item) => item.event === 'failed')
    );

    expect(events.find((item) => item.event === 'failed')).toMatchObject({
      data: expect.objectContaining({
        status: 'failed',
        phase: 'failed',
        error: 'boom',
      }),
    });
  });

  it('cleans up listeners when the client disconnects', async () => {
    const stream = await openSseStream(baseUrl, { ticket: ticketFor() });

    await waitFor(() => jobService.getListenerCount('job-1') === 1);

    stream.abortController.abort();

    await waitFor(() => jobService.getListenerCount('job-1') === 0);
  });

  // Only the stream handler's timers are faked: the sockets, the parser and the
  // promises of the test keep running on the real event loop.
  describe('duration cap', () => {
    const fakeHandlerTimers = () =>
      jest.useFakeTimers({
        doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask', 'Date', 'hrtime', 'performance'],
      });

    it('closes the stream 15 minutes after it opened, job still running', async () => {
      fakeHandlerTimers();
      const stream = await openSseStream(baseUrl, { ticket: ticketFor() });
      await readEvents(stream.reader, (items) => items.some((item) => item.event === 'connected'));

      jest.advanceTimersByTime(FIFTEEN_MINUTES_MS - 1);
      expect(jobService.getListenerCount('job-1')).toBe(1);

      jest.advanceTimersByTime(1);
      expect(jobService.getListenerCount('job-1')).toBe(0);
      await expect(readToEnd(stream.reader)).resolves.toBe(true);
    });

    it('clears its timers when the job ends first', async () => {
      fakeHandlerTimers();
      const stream = await openSseStream(baseUrl, { ticket: ticketFor() });
      await readEvents(stream.reader, (items) => items.some((item) => item.event === 'connected'));
      expect(jest.getTimerCount()).toBe(2);

      jobService.emit({ ...baseJob, status: 'completed', progress: 100, phase: 'completed' });
      await readToEnd(stream.reader);

      expect(jest.getTimerCount()).toBe(0);
    });
  });
});

async function openSseStream(
  baseUrl: string,
  { ticket, legacyToken, origin }: { ticket?: string; legacyToken?: string; origin?: string }
) {
  const abortController = new AbortController();
  const query = legacyToken ? `&token=${encodeURIComponent(legacyToken)}` : '';
  const response = await fetch(`${baseUrl}${STREAM_PATH}?jobId=job-1${query}`, {
    headers: {
      Accept: 'text/event-stream',
      ...(ticket ? { Authorization: `Bearer ${ticket}` } : {}),
      ...(origin ? { Origin: origin } : {}),
    },
    signal: abortController.signal,
  });

  if (!response.body) {
    throw new Error('Missing SSE response body');
  }

  return {
    response,
    abortController,
    reader: response.body.getReader(),
  };
}

/** Reads without any timer of its own, so it keeps working under fake timers. */
async function readEvents(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  predicate: (events: ParsedSseEvent[]) => boolean
): Promise<ParsedSseEvent[]> {
  const events: ParsedSseEvent[] = [];
  let buffer = '';
  for (;;) {
    const chunk = await reader.read();
    if (chunk.done) {
      throw new Error('Stream ended before the expected SSE events');
    }
    buffer += Buffer.from(chunk.value).toString('utf8');
    const parsed = parseSseBuffer(buffer);
    buffer = parsed.remainder;
    events.push(...parsed.events);
    if (predicate(events)) {
      return events;
    }
  }
}

async function readToEnd(reader: ReadableStreamDefaultReader<Uint8Array>): Promise<boolean> {
  for (;;) {
    const chunk = await reader.read();
    if (chunk.done) {
      return true;
    }
  }
}

async function collectEventsUntil(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  predicate: (events: ParsedSseEvent[]) => boolean,
  timeoutMs: number = 2000
): Promise<ParsedSseEvent[]> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      readEvents(reader, predicate),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('Timed out waiting for SSE events')), timeoutMs);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

function parseSseBuffer(buffer: string): { events: ParsedSseEvent[]; remainder: string } {
  const chunks = buffer.split('\n\n');
  const remainder = chunks.pop() ?? '';
  const events = chunks
    .map((chunk) => chunk.trim())
    .filter((chunk) => chunk.length > 0)
    .map((chunk) => {
      let eventName = 'message';
      let data = '';

      for (const line of chunk.split('\n')) {
        if (line.startsWith('event:')) {
          eventName = line.slice('event:'.length).trim();
        } else if (line.startsWith('data:')) {
          data += line.slice('data:'.length).trim();
        }
      }

      return {
        event: eventName,
        data: JSON.parse(data),
      } satisfies ParsedSseEvent;
    });

  return { events, remainder };
}

async function waitFor(assertion: () => boolean, timeoutMs: number = 1000): Promise<void> {
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    if (assertion()) {
      return;
    }

    await new Promise((resolve) => setTimeout(resolve, 10));
  }

  throw new Error('Timed out waiting for condition');
}
