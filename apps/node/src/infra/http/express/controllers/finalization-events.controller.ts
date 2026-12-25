import { type LoggerPort } from '@core-domain';
import { type Request, type RequestHandler, Router as createRouter } from 'express';

import {
  type FinalizationJob,
  type SessionFinalizationJobService,
} from '../../../sessions/session-finalization-job.service';
import { type FinalizationStreamTicketService } from '../finalization-stream-ticket.service';
import { type FinalizationStreamTokenService } from '../finalization-stream-token.service';
import { type FinalizationStreamAuthorizer } from '../middleware/backpressure.middleware';
import {
  allowObsidianDesktopOrigin,
  answerObsidianDesktopPreflight,
} from '../middleware/cors.middleware';

const FINALIZATION_STREAM_PATH = '/events/session/:sessionId/finalization';

// FINALIZATION_STREAM_PATH as Express matches it at the root of the app: case
// insensitive, optional trailing slash. finalization-stream-authorizer.test.ts
// mounts the real router to keep the two aligned.
const FINALIZATION_STREAM_PATH_PATTERN = /^\/events\/session\/([^/]+)\/finalization\/?$/i;

/** A stream lasts until its job ends, and never longer than this. */
const FINALIZATION_STREAM_MAX_DURATION_MS = 15 * 60 * 1000;

/** What opens a finalization stream. */
export interface FinalizationStreamAuth {
  /** Single-use tickets, sent as `Authorization: Bearer <ticket>`. */
  tickets: FinalizationStreamTicketService;
  /**
   * Set only under ADMIN_LEGACY_STREAM_TOKEN: the signed token of older plugins,
   * sent as `?token=`, is then still served. Absent, that form is answered 401.
   */
  legacyTokens?: FinalizationStreamTokenService;
}

type StreamCredential =
  | { kind: 'ticket'; ticket: string }
  | { kind: 'legacy'; token: string }
  | { kind: 'none' };

/**
 * The ticket wins when both forms are present, so a client cannot fall back on
 * the query once it sends a header.
 */
function readStreamCredential(req: Request): StreamCredential {
  const bearer = /^Bearer\s+(\S+)\s*$/i.exec(req.headers.authorization ?? '');
  if (bearer) {
    return { kind: 'ticket', ticket: bearer[1] };
  }

  const token = getSingleQueryParam(req.query.token);
  return token ? { kind: 'legacy', token } : { kind: 'none' };
}

/**
 * The preflight of the stream, mounted by createApp BEFORE the global CORS
 * middleware, which answers every OPTIONS itself. The plugin's fetch sends an
 * `Authorization` header, so the browser asks first; only this route, and only
 * for the Obsidian origin, answers here. Any other preflight goes on to the
 * global middleware, unchanged.
 */
export const finalizationStreamPreflight = createRouter().options(
  FINALIZATION_STREAM_PATH,
  answerObsidianDesktopPreflight
);

/**
 * Builds the check the backpressure middleware uses to recognise an
 * authenticated finalization stream. It sits next to the stream handler it
 * mirrors: same route, same credential reader, same checks, and a test that
 * compares both on the real router. The middleware adds its own cheap
 * prefilter (GET, SSE Accept header) before calling it. The stream URL handed
 * to the plugin is still built separately, by the session controller.
 *
 * It only checks the ticket: the stream handler, which runs after it, consumes
 * it. An unknown, expired or out-of-scope ticket is not exempt.
 *
 * It runs before routing, so the session id comes from the path, decoded the
 * way Express decodes route parameters. The query is already parsed by Express
 * at that point.
 */
export function createFinalizationStreamAuthorizer({
  tickets,
  legacyTokens,
}: FinalizationStreamAuth): FinalizationStreamAuthorizer {
  return (req: Request): boolean => {
    const match = FINALIZATION_STREAM_PATH_PATTERN.exec(req.path);
    if (!match) {
      return false;
    }

    let sessionId: string;
    try {
      sessionId = decodeURIComponent(match[1]);
    } catch {
      return false;
    }

    const jobId = getSingleQueryParam(req.query.jobId);
    if (!jobId) {
      return false;
    }

    const credential = readStreamCredential(req);
    switch (credential.kind) {
      case 'ticket':
        return tickets.check(credential.ticket, sessionId, jobId).ok;
      case 'legacy':
        return legacyTokens?.validateToken(credential.token, sessionId, jobId).ok ?? false;
      case 'none':
        return false;
    }
  };
}

export function createFinalizationEventsController(
  finalizationJobService: SessionFinalizationJobService,
  { tickets, legacyTokens }: FinalizationStreamAuth,
  logger?: LoggerPort
) {
  const router = createRouter();
  const log = logger?.child({ module: 'finalizationEventsController' });

  // Typed explicitly: extracted from the `router.get` call, the handler would
  // otherwise lose the contextual `RouteParameters` inference and `req.params`
  // would widen to a dictionary of strings, where a misspelt param still compiles.
  const streamFinalization: RequestHandler<{ sessionId: string }> = (req, res) => {
    const { sessionId } = req.params;
    const jobId = getSingleQueryParam(req.query.jobId);

    if (!jobId) {
      log?.warn('Finalization SSE request missing jobId', { sessionId });
      return res.status(400).json({ error: 'missing jobId' });
    }

    const credential = readStreamCredential(req);
    if (credential.kind === 'legacy') {
      if (!legacyTokens) {
        log?.warn('Finalization SSE query token refused (ADMIN_LEGACY_STREAM_TOKEN is off)', {
          sessionId,
          jobId,
        });
        return res.status(401).json({ error: 'legacy_token_disabled' });
      }

      const validation = legacyTokens.validateToken(credential.token, sessionId, jobId);
      if (!validation.ok) {
        const statusCode = validation.reason === 'expired' ? 410 : 403;
        log?.warn('Finalization SSE legacy token rejected', {
          sessionId,
          jobId,
          reason: validation.reason,
        });
        return res.status(statusCode).json({ error: validation.reason });
      }
      log?.warn('Finalization SSE served with a legacy query token (ADMIN_LEGACY_STREAM_TOKEN)', {
        sessionId,
        jobId,
      });
    } else {
      const check = tickets.consume(
        credential.kind === 'ticket' ? credential.ticket : undefined,
        sessionId,
        jobId
      );
      if (!check.ok) {
        log?.warn('Finalization SSE ticket rejected', { sessionId, jobId, reason: check.reason });
        return res.status(401).json({ error: check.reason });
      }
    }

    const initialJob = finalizationJobService.getJobStatus(jobId);
    if (!initialJob || initialJob.sessionId !== sessionId) {
      log?.warn('Finalization SSE job not found', { sessionId, jobId });
      return res.status(404).json({ error: 'job_not_found' });
    }

    const clientId = Math.random().toString(36).slice(2, 10);
    log?.debug('Finalization SSE client connected', { clientId, sessionId, jobId });

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-store');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders();

    let closed = false;
    let heartbeatInterval: NodeJS.Timeout | null = null;
    let maxDurationTimeout: NodeJS.Timeout | null = null;
    let unsubscribe: (() => void) | null = null;

    const cleanup = () => {
      if (closed) {
        return;
      }

      closed = true;
      if (heartbeatInterval) {
        clearInterval(heartbeatInterval);
        heartbeatInterval = null;
      }

      if (maxDurationTimeout) {
        clearTimeout(maxDurationTimeout);
        maxDurationTimeout = null;
      }

      unsubscribe?.();
      unsubscribe = null;
      log?.debug('Finalization SSE client disconnected', { clientId, sessionId, jobId });
    };

    const sendEvent = (eventName: string, payload: unknown) => {
      if (closed) {
        return;
      }

      res.write(`event: ${eventName}\n`);
      res.write(`data: ${JSON.stringify(payload)}\n\n`);
    };

    const emitJobEvent = (job: FinalizationJob) => {
      const payload = toJobStatusPayload(job);

      if (job.status === 'completed') {
        sendEvent('completed', payload);
        cleanup();
        res.end();
        return;
      }

      if (job.status === 'failed') {
        sendEvent('failed', payload);
        cleanup();
        res.end();
        return;
      }

      sendEvent('status', payload);
    };

    sendEvent('connected', toJobStatusPayload(initialJob));

    unsubscribe = finalizationJobService.subscribe(jobId, (job) => {
      if (job.sessionId !== sessionId) {
        return;
      }

      emitJobEvent(job);
    });

    heartbeatInterval = setInterval(() => {
      try {
        sendEvent('heartbeat', { timestamp: new Date().toISOString() });
      } catch {
        cleanup();
      }
    }, 30000);

    if (heartbeatInterval.unref) {
      heartbeatInterval.unref();
    }

    // Whatever the job does, the stream ends here; the plugin then falls back to
    // status polling.
    maxDurationTimeout = setTimeout(() => {
      log?.debug('Finalization SSE stream reached its maximum duration', {
        clientId,
        sessionId,
        jobId,
      });
      cleanup();
      res.end();
    }, FINALIZATION_STREAM_MAX_DURATION_MS);

    if (maxDurationTimeout.unref) {
      maxDurationTimeout.unref();
    }

    if (initialJob.status === 'completed' || initialJob.status === 'failed') {
      emitJobEvent(initialJob);
      return;
    }

    req.on('close', cleanup);
    req.on('error', () => cleanup());
  };

  // This stream is the only request the plugin makes that the browser subjects to
  // CORS; everything else goes through Obsidian's `requestUrl`, which bypasses it.
  // The allowance is mounted on this route rather than on the global middleware so
  // that `ALLOWED_ORIGINS` stays the sole authority everywhere else.
  router.get(FINALIZATION_STREAM_PATH, allowObsidianDesktopOrigin, streamFinalization);

  return router;
}

function getSingleQueryParam(value: unknown): string | undefined {
  if (typeof value === 'string') {
    return value;
  }

  if (Array.isArray(value) && value.length > 0 && typeof value[0] === 'string') {
    return value[0];
  }

  return undefined;
}

function toJobStatusPayload(job: FinalizationJob) {
  return {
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
  };
}
