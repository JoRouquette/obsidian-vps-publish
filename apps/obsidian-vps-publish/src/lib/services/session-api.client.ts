import { type PublicationPreview, type UploadSessionNote } from '@core-application';
import { type HttpResponseHandler } from '@core-application/vault-parsing/handler/http-response.handler';
import {
  API_PROTOCOL_VERSION,
  type CustomIndexConfig,
  type FinalizationPhase,
  type IgnoreRule,
  MassDeleteBlockedError,
  type VpsConfig,
} from '@core-domain';
import { type ChunkedData } from '@core-domain/entities/chunked-data';
import { type HttpResponse } from '@core-domain/entities/http-response';
import { type LoggerPort } from '@core-domain/ports/logger-port';
import type { RequestUrlResponse } from 'obsidian';

import { translate } from '../../i18n';
import type { Translations } from '../../i18n/locales';
import type { RejectedAsset } from '../utils/publication-report';
import { requestUrlWithRetry, type RetryConfig } from '../utils/request-with-retry.util';

export interface StartSessionResponse {
  sessionId: string;
  maxBytesPerRequest: number;
  existingAssetHashes?: string[];
  /** Hashes of the original bytes of the images the server optimized with its current settings. */
  existingSourceHashes?: string[];
  existingSourceNoteHashesByVaultPath?: Record<string, string>;
  pipelineChanged?: boolean;
}

interface FinalizationStatusResponse {
  jobId: string;
  sessionId: string;
  status: 'pending' | 'processing' | 'completed' | 'failed';
  progress: number;
  phase?: FinalizationPhase;
  phaseTimings?: Record<string, number>;
  contentRevision?: string;
  createdAt?: string;
  startedAt?: string | null;
  completedAt?: string | null;
  error?: string;
  result?: {
    promotionStats?: {
      notesPublished: number;
      notesDeduplicated: number;
      notesDeleted: number;
      assetsPublished: number;
      assetsDeduplicated: number;
    };
    contentRevision?: string;
  } & FinalizationReport;
}

/** What the server says about a finished publication, beyond its counts. */
export interface FinalizationReport {
  warnings?: string[];
  brokenLinks?: { count: number; items: { page: string; target: string }[] };
  finalizationTimings?: Record<string, number>;
}

type FinishOutcome = {
  promotionStats?: FinishSessionResponse['promotionStats'];
} & FinalizationReport;

function toFinishOutcome(result: FinalizationStatusResponse['result']): FinishOutcome {
  return {
    promotionStats: result?.promotionStats,
    warnings: result?.warnings,
    brokenLinks: result?.brokenLinks,
    finalizationTimings: result?.finalizationTimings,
  };
}

/**
 * The stream is opened with a single-use ticket asked from `ticketUrl` with the API key, sent
 * in the `Authorization` header: no credential travels in the stream URL.
 */
interface FinalizationRealtimeMetadata {
  transport: 'sse';
  streamUrl: string;
  ticketUrl: string;
}

interface FinishSessionResponse {
  promotionStats?: {
    notesPublished: number;
    notesDeduplicated: number;
    notesDeleted: number;
    assetsPublished: number;
    assetsDeduplicated: number;
  };
  jobId?: string;
  realtime?: FinalizationRealtimeMetadata;
}

interface SseEvent {
  name: string;
  data: string;
}

/**
 * Retries for a single finalization status request. `requestUrlWithRetry` already
 * honours the server's `Retry-After` header and its `retryAfterMs` body hint, so
 * enabling retries here is what makes the client obey the backpressure it is told
 * about. It was previously set to zero retries, which turned every 429 into an
 * immediate failure handed back to the polling loop.
 */
const FINALIZATION_STATUS_RETRY_CONFIG: RetryConfig = {
  maxRetries: 3,
  initialDelayMs: 1000,
  maxDelayMs: 15000,
  backoffMultiplier: 2,
};

/** Interval between two status polls while the server answers normally. */
const TICKET_RETRY_DELAYS_MS = [1_000, 3_000];
const FINALIZATION_POLL_INTERVAL_MS = 1500;

/**
 * Ceiling for the polling interval once the server starts pushing back. Without
 * it the loop kept polling every {@link FINALIZATION_POLL_INTERVAL_MS} for the
 * whole ten-minute window, so a server answering 429 was asked again at the
 * nominal rate — amplifying the very load it was reporting.
 */
const FINALIZATION_POLL_MAX_INTERVAL_MS = 30000;

/** Applied to the polling interval on each consecutive backpressure signal. */
const FINALIZATION_POLL_BACKOFF_MULTIPLIER = 2;

const FINALIZATION_SSE_CONNECT_TIMEOUT_MS = 10000;
const FINALIZATION_SSE_IDLE_TIMEOUT_MS = 45000;

export class SessionApiClient {
  constructor(
    private readonly baseUrl: string,
    private readonly apiKey: VpsConfig['apiKey'],
    private readonly responseHandler: HttpResponseHandler<RequestUrlResponse>,
    private readonly logger: LoggerPort,
    private readonly translations?: Translations,
    private readonly requestContext?: { uploadRunId?: string }
  ) {
    this.logger = logger.child({
      component: 'SessionApiClient',
      ...(requestContext?.uploadRunId ? { uploadRunId: requestContext.uploadRunId } : {}),
    });
    this.logger.debug('SessionApiClient initialized', { baseUrl });
  }

  private buildUrl(path: string): string {
    return `${this.baseUrl.replace(/\/$/, '')}${path}`;
  }

  private async postJson<TBody>(
    path: string,
    body: TBody,
    retryConfig?: RetryConfig
  ): Promise<HttpResponse> {
    return this.requestJson(path, 'POST', body, retryConfig);
  }

  private async getJson(path: string, retryConfig?: RetryConfig): Promise<HttpResponse> {
    return this.requestJson(path, 'GET', undefined, retryConfig);
  }

  private async requestJson<TBody>(
    path: string,
    method: 'GET' | 'POST',
    body?: TBody,
    retryConfig?: RetryConfig
  ): Promise<HttpResponse> {
    const url = this.buildUrl(path);
    const res = await requestUrlWithRetry(
      {
        url,
        method,
        headers: {
          'x-api-key': this.apiKey,
          ...(this.requestContext?.uploadRunId
            ? { 'x-upload-run-id': this.requestContext.uploadRunId }
            : {}),
          ...(method === 'POST' ? { 'Content-Type': 'application/json' } : {}),
        },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
        throw: false,
      },
      retryConfig,
      this.logger
    );

    return this.responseHandler.handleResponseAsync({
      response: res,
      url,
    });
  }

  async startSession(payload: {
    notesPlanned: number;
    assetsPlanned: number;
    maxBytesPerRequest: number;
    calloutStyles?: { path: string; css: string }[];
    customIndexConfigs?: CustomIndexConfig[];
    ignoreRules?: IgnoreRule[];
    ignoredTags?: string[];
    ignoredFrontmatterKeys?: string[];
    folderDisplayNames?: Record<string, string>;
    pipelineSignature?: { version: string; renderSettingsHash: string };
    locale?: 'en' | 'fr';
    deduplicationEnabled?: boolean;
  }): Promise<StartSessionResponse> {
    const result = await this.postJson('/api/session/start', {
      notesPlanned: payload.notesPlanned,
      assetsPlanned: payload.assetsPlanned,
      batchConfig: { maxBytesPerRequest: payload.maxBytesPerRequest },
      calloutStyles: payload.calloutStyles ?? [],
      customIndexConfigs: payload.customIndexConfigs ?? [],
      ignoreRules: payload.ignoreRules ?? [],
      ignoredTags: payload.ignoredTags ?? [],
      ignoredFrontmatterKeys: payload.ignoredFrontmatterKeys ?? [],
      folderDisplayNames: payload.folderDisplayNames ?? {},
      pipelineSignature: payload.pipelineSignature,
      locale: payload.locale,
      deduplicationEnabled: payload.deduplicationEnabled ?? true,
      protocolVersion: API_PROTOCOL_VERSION,
    });

    if (result.isError) {
      // 426: the server no longer accepts the contract of this plugin version.
      const key = result.httpStatus?.startsWith('426')
        ? 'sessionErrors.pluginOutdated'
        : 'sessionErrors.startFailed';
      const errorMsg = this.translations
        ? translate(this.translations, key)
        : 'startSession failed';
      throw new Error(errorMsg, { cause: result.error });
    }

    // La réponse du serveur est une donnée externe : elle est lue et validée ici,
    // pas désérialisée à l'aveugle. L'erreur technique reste accessible en `cause`.
    let session: StartSessionResponse;
    try {
      session = readStartSessionResponse(result.text ?? '', this.logger);
    } catch (error) {
      const errorMsg = this.translations
        ? translate(this.translations, 'sessionErrors.startFailed')
        : 'startSession failed';
      throw new Error(errorMsg, { cause: error });
    }

    const serverLimit = session.maxBytesPerRequest;
    const effectiveLimit =
      payload.maxBytesPerRequest > 0
        ? Math.min(payload.maxBytesPerRequest, serverLimit)
        : serverLimit;

    this.logger.debug('Resolved effective request size limit', {
      requestedMaxBytesPerRequest: payload.maxBytesPerRequest,
      serverMaxBytesPerRequest: serverLimit,
      effectiveMaxBytesPerRequest: effectiveLimit,
    });

    return {
      ...session,
      maxBytesPerRequest: effectiveLimit,
    };
  }

  async uploadNotes(sessionId: string, notes: UploadSessionNote[]): Promise<void> {
    this.logger.debug('Uploading notes', { sessionId, notesCount: notes.length });
    const result = await this.postJson(`/api/session/${sessionId}/notes/upload`, {
      notes,
    });
    if (result.isError) {
      const errorMsg = this.translations
        ? translate(this.translations, 'sessionErrors.uploadNotesFailed')
        : 'uploadNotes failed';
      throw new Error(errorMsg, { cause: result.error });
    }
  }

  async uploadAssets(sessionId: string, assets: unknown[]): Promise<void> {
    const result = await this.postJson(`/api/session/${sessionId}/assets/upload`, {
      assets,
    });
    if (result.isError) {
      const errorMsg = this.translations
        ? translate(this.translations, 'sessionErrors.uploadAssetsFailed')
        : 'uploadAssets failed';
      throw new Error(errorMsg, { cause: result.error });
    }
  }

  /**
   * Declares the images the plugin does not send because the server already holds their optimized
   * version. The server resolves each one to the path it published it under. Answers the paths of
   * the images the server could not resolve: the caller must send their bytes.
   */
  async registerSkippedImages(
    sessionId: string,
    skippedImages: { relativePath: string; sourceHash: string }[]
  ): Promise<string[]> {
    const result = await this.postJson(`/api/session/${sessionId}/assets/upload`, {
      skippedImages,
    });
    if (result.isError) {
      const errorMsg = this.translations
        ? translate(this.translations, 'sessionErrors.uploadAssetsFailed')
        : 'registerSkippedImages failed';
      throw new Error(errorMsg, { cause: result.error });
    }
    return readUnresolvedImages(result.text);
  }

  /**
   * UploadIds of the batches the server already processed in this session, to skip them when a
   * session is resumed. Never throws: a server without the route (404) or any failure yields an
   * empty list, and every batch is sent as before.
   */
  async getUploadedBatchIds(sessionId: string): Promise<string[]> {
    try {
      const result = await this.getJson(`/api/session/${sessionId}/uploads`);
      if (result.isError) {
        if (!result.httpStatus?.startsWith('404')) {
          this.logger.warn('Acknowledged batches unavailable, every batch is sent', {
            sessionId,
            httpStatus: result.httpStatus,
          });
        }
        return [];
      }
      const payload = JSON.parse(result.text) as { uploadIds?: unknown } | null;
      const uploadIds = readStringArray(payload?.uploadIds);
      if (uploadIds === undefined) {
        this.logger.warn('Ignoring malformed "uploadIds" in the uploads response', { sessionId });
      }
      return uploadIds ?? [];
    } catch (error) {
      this.logger.warn('Acknowledged batches unavailable, every batch is sent', {
        sessionId,
        error: error instanceof Error ? error.message : String(error),
      });
      return [];
    }
  }

  /**
   * Upload a single chunk (used by ChunkedUploadService)
   */
  async uploadChunk(sessionId: string, chunk: ChunkedData): Promise<void> {
    const result = await this.postJson(`/api/session/${sessionId}/notes/upload`, chunk);
    if (result.isError) {
      // Check if it's a 202 (chunk received, waiting for more)
      if (result.text && result.text.includes('"status":"chunk_received"')) {
        this.logger.debug('Chunk acknowledged by server', {
          sessionId,
          chunkIndex: chunk.metadata.chunkIndex,
        });
        return;
      }
      throw new Error('uploadChunk failed', { cause: result.error });
    }
  }

  /**
   * Upload asset chunk (used by ChunkedUploadService)
   */
  /** Answers the files that the server refused, once the last chunk of a batch is processed. */
  async uploadAssetChunk(sessionId: string, chunk: ChunkedData): Promise<RejectedAsset[]> {
    const result = await this.postJson(`/api/session/${sessionId}/assets/upload`, chunk);
    if (result.isError) {
      if (result.text && result.text.includes('"status":"chunk_received"')) {
        this.logger.debug('Asset chunk acknowledged by server', {
          sessionId,
          chunkIndex: chunk.metadata.chunkIndex,
        });
        return [];
      }
      throw new Error('uploadAssetChunk failed', { cause: result.error });
    }
    return readRejectedAssets(result.text);
  }

  /** What the finish of this session would change. Nothing is published. */
  async previewSession(sessionId: string, vaultPaths: string[]): Promise<PublicationPreview> {
    const result = await this.postJson(`/api/session/${sessionId}/preview`, { vaultPaths });
    if (result.isError) {
      const errorMsg = this.translations
        ? translate(this.translations, 'sessionErrors.previewFailed')
        : 'previewSession failed';
      throw new Error(errorMsg, { cause: result.error });
    }
    return JSON.parse(result.text ?? '{}') as PublicationPreview;
  }

  async finishSession(
    sessionId: string,
    payload: {
      notesProcessed: number;
      assetsProcessed: number;
      /** Vault paths of every publishable note: the server keeps only the pages of these notes. */
      vaultPaths?: string[];
      /** Hashes of the assets skipped as already published: the server keeps them in production. */
      unchangedAssetHashes?: string[];
      /** Sent after the publisher confirmed a `MassDeleteRefusedError`. */
      allowMassDelete?: boolean;
    },
    options?: {
      onFinalizationUpdate?: (status: FinalizationStatusResponse) => void;
    }
  ): Promise<FinishOutcome> {
    const result = await this.postJson(`/api/session/${sessionId}/finish`, payload);
    if (result.isError) {
      const errorMsg = this.translations
        ? translate(this.translations, 'sessionErrors.finishFailed')
        : 'finishSession failed';
      throw new Error(errorMsg, { cause: result.error });
    }
    const parsed = JSON.parse(result.text ?? '{}') as FinishSessionResponse | undefined;

    if (parsed?.jobId) {
      options?.onFinalizationUpdate?.({
        jobId: parsed.jobId,
        sessionId,
        status: 'pending',
        progress: 0,
        phase: 'queued',
      });

      if (parsed.realtime?.transport === 'sse') {
        try {
          return await this.waitForFinalizationViaSse(
            sessionId,
            parsed.jobId,
            parsed.realtime,
            options?.onFinalizationUpdate
          );
        } catch (error) {
          if (error instanceof FinalizationTerminalError) {
            throw error;
          }

          const realtimeError = error as FinalizationRealtimeError;
          this.logger.warn('SSE finalization failed, falling back to polling', {
            sessionId,
            jobId: parsed.jobId,
            reason: realtimeError.reason ?? 'unknown',
            error: error instanceof Error ? error.message : String(error),
          });
        }
      }

      return this.waitForFinalization(sessionId, parsed.jobId, options?.onFinalizationUpdate);
    }

    return {
      promotionStats: parsed?.promotionStats,
    };
  }

  private finalizationFailure(error: string | undefined, jobId: string): Error {
    const message = this.finalizationFailureMessage(error, jobId);
    return error?.startsWith(`${MassDeleteBlockedError.code}:`)
      ? new MassDeleteRefusedError(message)
      : new FinalizationTerminalError(message);
  }

  /**
   * Message shown when a finalization job fails. A job refused because production moved on
   * since the session opened (`STALE_BASE_REVISION:` prefix, set by the server) gets a
   * dedicated "publish again" message; any other error keeps the server message.
   */
  private finalizationFailureMessage(error: string | undefined, jobId: string): string {
    if (error?.startsWith('STALE_BASE_REVISION:')) {
      return this.translations
        ? translate(this.translations, 'sessionErrors.staleBaseRevision')
        : 'The site was published in the meantime: publish again.';
    }
    return error || `Finalization job failed: ${jobId}`;
  }

  async abortSession(sessionId: string): Promise<void> {
    const result = await this.postJson(`/api/session/${sessionId}/abort`, {});
    if (result.isError) {
      const errorMsg = this.translations
        ? translate(this.translations, 'sessionErrors.abortFailed')
        : 'abortSession failed';
      throw new Error(errorMsg, { cause: result.error });
    }
  }

  async cleanupVps(targetName: string): Promise<void> {
    const result = await this.postJson('/api/maintenance/cleanup', { targetName });
    if (result.isError) {
      const errorMsg = this.translations
        ? translate(this.translations, 'sessionErrors.cleanupFailed')
        : 'cleanupVps failed';
      throw new Error(errorMsg, { cause: result.error });
    }
    this.logger.debug('VPS cleanup completed', { targetName });
  }

  private async waitForFinalization(
    sessionId: string,
    jobId: string,
    onFinalizationUpdate?: (status: FinalizationStatusResponse) => void
  ): Promise<FinishOutcome> {
    const timeoutMs = 10 * 60 * 1000;
    const startTime = Date.now();

    // Grows on each backpressure signal reported to this loop, so a loaded server
    // is not asked again at the nominal rate for the whole timeout window.
    //
    // It resets on any poll that comes back without an error — including one whose
    // internal retries absorbed a 429 or three. Under moderate but persistent
    // throttling the outer interval therefore stays nominal; the load is bounded by
    // the retry backoff inside `requestUrlWithRetry`, not by this one.
    let pollIntervalMs = FINALIZATION_POLL_INTERVAL_MS;
    const backOff = (): number => {
      pollIntervalMs = Math.min(
        pollIntervalMs * FINALIZATION_POLL_BACKOFF_MULTIPLIER,
        FINALIZATION_POLL_MAX_INTERVAL_MS
      );
      return pollIntervalMs;
    };

    /**
     * Sleeps without overshooting the timeout window, and reports whether any
     * budget is left. The loop only checks its budget at the top, so an unbounded
     * sleep here would let a run end well past `timeoutMs`: each iteration can burn
     * seconds of internal retries before reaching this point, and the interval above
     * climbs to {@link FINALIZATION_POLL_MAX_INTERVAL_MS}. Returning `false` ends the
     * loop on the timeout path instead.
     */
    const sleepWithinBudget = async (delayMs: number): Promise<boolean> => {
      const remainingMs = timeoutMs - (Date.now() - startTime);
      if (remainingMs <= 0) {
        return false;
      }

      await sleep(Math.min(delayMs, remainingMs));
      return true;
    };

    while (Date.now() - startTime < timeoutMs) {
      let result: HttpResponse;
      try {
        result = await this.getJson(
          `/api/session/${sessionId}/status`,
          FINALIZATION_STATUS_RETRY_CONFIG
        );
      } catch (error) {
        if (isTransientBackpressureError(error)) {
          const delayMs = backOff();
          this.logger.warn('Finalization status polling throttled by server backpressure', {
            sessionId,
            jobId,
            error: error instanceof Error ? error.message : String(error),
            nextPollInMs: delayMs,
          });
          if (!(await sleepWithinBudget(delayMs))) {
            break;
          }
          continue;
        }
        throw error;
      }

      if (result.isError) {
        if (isTransientBackpressureResponse(result)) {
          const delayMs = backOff();
          this.logger.warn('Finalization status polling returned HTTP 429', {
            sessionId,
            jobId,
            httpStatus: result.httpStatus,
            nextPollInMs: delayMs,
          });
          if (!(await sleepWithinBudget(delayMs))) {
            break;
          }
          continue;
        }
        throw new Error('finalization status polling failed', { cause: result.error });
      }

      pollIntervalMs = FINALIZATION_POLL_INTERVAL_MS;

      const parsed = JSON.parse(result.text ?? '{}') as FinalizationStatusResponse;
      onFinalizationUpdate?.(parsed);
      this.logger.debug('Finalization job status polled', {
        sessionId,
        jobId,
        status: parsed.status,
        progress: parsed.progress,
        phase: parsed.phase,
      });

      if (parsed.status === 'completed') {
        return toFinishOutcome(parsed.result);
      }

      if (parsed.status === 'failed') {
        throw this.finalizationFailure(parsed.error, jobId);
      }

      if (!(await sleepWithinBudget(pollIntervalMs))) {
        break;
      }
    }

    throw new Error(
      `Finalization polling timed out after ${Date.now() - startTime}ms ` +
        `(budget ${timeoutMs}ms) for ${jobId}`
    );
  }

  private async waitForFinalizationViaSse(
    sessionId: string,
    jobId: string,
    realtime: FinalizationRealtimeMetadata,
    onFinalizationUpdate?: (status: FinalizationStatusResponse) => void
  ): Promise<FinishOutcome> {
    // Détection de capacité : le plugin tourne dans le renderer Electron, où `fetch` est porté
    // par `window`. `requestUrl` d'Obsidian ne sait pas lire une réponse en flux.
    if (typeof window.fetch !== 'function') {
      throw new FinalizationRealtimeError('unsupported', 'fetch is not available in this runtime');
    }

    if (!realtime.streamUrl || !realtime.ticketUrl) {
      throw new FinalizationRealtimeError('invalid_metadata', 'Realtime metadata is incomplete');
    }

    const ticket = await this.requestStreamTicket(realtime.ticketUrl, jobId);
    const streamUrl = this.buildUrl(realtime.streamUrl);

    this.logger.debug('Connecting to finalization SSE stream', {
      sessionId,
      jobId,
      streamUrl: new URL(streamUrl).pathname,
    });

    const abortController = new AbortController();
    let body: ReadableStream<Uint8Array> | null = null;
    let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
    let connected = false;
    let timeoutError: FinalizationRealtimeError | undefined;
    let timer: number | undefined;

    // A stream already closed or errored rejects `cancel()`: there is nothing left to release.
    const closeStream = () => void (reader ?? body)?.cancel().catch(() => undefined);

    // On timeout, aborting ends a pending `fetch` and cancelling ends a pending `read()`: the
    // loop below then rethrows `timeoutError`.
    const armTimeout = (delayMs: number, message: string) => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        timeoutError = new FinalizationRealtimeError('timeout', message);
        abortController.abort();
        closeStream();
      }, delayMs);
    };

    const streamLostError = (): FinalizationRealtimeError =>
      timeoutError ??
      (connected
        ? new FinalizationRealtimeError(
            'network_error',
            'Finalization SSE stream disconnected before terminal status'
          )
        : new FinalizationRealtimeError(
            'connection_error',
            'Finalization SSE connection could not be established'
          ));

    const markConnected = () => {
      connected = true;
      armTimeout(
        FINALIZATION_SSE_IDLE_TIMEOUT_MS,
        `SSE finalization stream timed out after ${FINALIZATION_SSE_IDLE_TIMEOUT_MS}ms`
      );
    };

    const parseStatusEvent = (event: SseEvent): FinalizationStatusResponse => {
      try {
        return JSON.parse(event.data) as FinalizationStatusResponse;
      } catch {
        throw new FinalizationRealtimeError(
          'invalid_payload',
          `SSE ${event.name} event contained invalid JSON`
        );
      }
    };

    /** Returns the result on `completed`, throws on `failed`, and `undefined` otherwise. */
    const handleEvent = (event: SseEvent): FinishOutcome | undefined => {
      if (event.name === 'heartbeat') {
        markConnected();
        this.logger.debug('Finalization SSE heartbeat received', { sessionId, jobId });
        return undefined;
      }

      if (!['connected', 'status', 'completed', 'failed'].includes(event.name)) {
        return undefined;
      }

      const payload = parseStatusEvent(event);
      markConnected();
      onFinalizationUpdate?.(payload);
      this.logger.debug('Finalization SSE event received', {
        sessionId,
        jobId,
        source: event.name,
        status: payload.status,
        progress: payload.progress,
        phase: payload.phase,
      });

      if (event.name === 'completed') {
        return toFinishOutcome(payload.result);
      }

      if (event.name === 'failed') {
        throw this.finalizationFailure(payload.error, jobId);
      }

      return undefined;
    };

    armTimeout(
      FINALIZATION_SSE_CONNECT_TIMEOUT_MS,
      `SSE connection was not established within ${FINALIZATION_SSE_CONNECT_TIMEOUT_MS}ms`
    );

    try {
      let response: Response;
      try {
        response = await window.fetch(streamUrl, {
          method: 'GET',
          headers: { Authorization: `Bearer ${ticket}`, Accept: 'text/event-stream' },
          credentials: 'omit',
          cache: 'no-store',
          signal: abortController.signal,
        });
      } catch {
        throw streamLostError();
      }

      body = response.body;
      if (response.status === 401) {
        throw new FinalizationRealtimeError(
          'auth_expired',
          'Finalization SSE stream refused the ticket'
        );
      }
      if (!response.ok || !body) {
        throw new FinalizationRealtimeError(
          'connection_error',
          `Finalization SSE stream answered HTTP ${response.status}`
        );
      }

      reader = body.getReader();
      const decoder = new TextDecoder();
      const parse = createSseParser();

      for (;;) {
        let chunk: ReadableStreamReadResult<Uint8Array>;
        try {
          chunk = await reader.read();
        } catch {
          throw streamLostError();
        }

        if (chunk.done) {
          throw streamLostError();
        }

        for (const event of parse(decoder.decode(chunk.value, { stream: true }))) {
          const result = handleEvent(event);
          if (result) {
            return result;
          }
        }
      }
    } finally {
      window.clearTimeout(timer);
      closeStream();
    }
  }

  /**
   * Asks the single-use ticket (valid 30 s) that opens the finalization stream. The request
   * carries the API key like any other call; the ticket alone then opens the stream.
   */
  private async requestStreamTicket(ticketUrl: string, jobId: string): Promise<string> {
    let result = await this.postJson(ticketUrl, { jobId });
    // A finalization loads the server, which then sheds requests: ask again before giving up.
    for (const delayMs of TICKET_RETRY_DELAYS_MS) {
      if (!isTransientBackpressureResponse(result)) break;
      await sleep(delayMs);
      result = await this.postJson(ticketUrl, { jobId });
    }
    if (result.isError) {
      throw new FinalizationRealtimeError(
        'connection_error',
        `Stream ticket request failed (${result.httpStatus ?? 'no status'})`
      );
    }

    let ticket: unknown;
    try {
      ticket = (JSON.parse(result.text ?? '') as { ticket?: unknown } | null)?.ticket;
    } catch {
      ticket = undefined;
    }

    if (typeof ticket !== 'string' || ticket === '') {
      throw new FinalizationRealtimeError(
        'invalid_metadata',
        'Stream ticket response carries no ticket'
      );
    }

    return ticket;
  }
}

class FinalizationTerminalError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'FinalizationTerminalError';
  }
}

/** The server refused to remove a large share of the site: the publisher may confirm. */
export class MassDeleteRefusedError extends FinalizationTerminalError {
  constructor(message: string) {
    super(message);
    this.name = 'MassDeleteRefusedError';
  }
}

class FinalizationRealtimeError extends Error {
  constructor(
    readonly reason:
      | 'unsupported'
      | 'invalid_metadata'
      | 'auth_expired'
      | 'invalid_payload'
      | 'timeout'
      | 'connection_error'
      | 'network_error',
    message: string
  ) {
    super(message);
    this.name = 'FinalizationRealtimeError';
  }
}

/** The `errors` of an assets upload response. A 202 or an unreadable body holds none. */
function readRejectedAssets(body: string | undefined): RejectedAsset[] {
  try {
    const errors = (JSON.parse(body ?? '') as { errors?: unknown } | null)?.errors;
    return Array.isArray(errors)
      ? errors.filter(
          (item): item is RejectedAsset =>
            typeof (item as RejectedAsset | null)?.assetName === 'string' &&
            typeof (item as RejectedAsset).message === 'string'
        )
      : [];
  } catch {
    return [];
  }
}

function isTransientBackpressureError(error: unknown): boolean {
  if (!(error instanceof Error)) {
    return false;
  }

  return /(?:^|\s)429(?:\s|$)/.test(error.message) || /server under load/i.test(error.message);
}

function isTransientBackpressureResponse(response: HttpResponse): boolean {
  return response.isError && response.httpStatus?.startsWith('429') === true;
}

/**
 * Lit et valide la réponse de `/api/session/start`.
 *
 * `sessionId` et `maxBytesPerRequest` sont indispensables : une réponse qui n'en
 * porte pas d'exploitable fait échouer la session immédiatement, plutôt que de
 * laisser une valeur manquante casser plus loin sans indice. Les champs
 * optionnels, eux, ne sont que des optimisations : une forme inattendue est
 * signalée puis ignorée.
 */
function readStartSessionResponse(rawText: string, logger: LoggerPort): StartSessionResponse {
  const payload = parseSessionPayload(rawText);

  const response: StartSessionResponse = {
    sessionId: readSessionId(payload),
    maxBytesPerRequest: readServerLimit(payload),
    existingAssetHashes: [],
    existingSourceHashes: [],
    existingSourceNoteHashesByVaultPath: {},
  };

  const assetHashes = payload.existingAssetHashes;
  if (assetHashes !== undefined && assetHashes !== null) {
    const read = readStringArray(assetHashes);
    if (read === undefined) {
      logger.warn('Ignoring malformed "existingAssetHashes" in the session start response');
    } else {
      response.existingAssetHashes = read;
    }
  }

  // Absent from an older server: the images are then sent as before.
  const sourceHashes = payload.existingSourceHashes;
  if (sourceHashes !== undefined && sourceHashes !== null) {
    const read = readStringArray(sourceHashes);
    if (read === undefined) {
      logger.warn('Ignoring malformed "existingSourceHashes" in the session start response');
    } else {
      response.existingSourceHashes = read;
    }
  }

  const noteHashes = payload.existingSourceNoteHashesByVaultPath;
  if (noteHashes !== undefined && noteHashes !== null) {
    const read = readStringRecord(noteHashes);
    if (read === undefined) {
      logger.warn(
        'Ignoring malformed "existingSourceNoteHashesByVaultPath" in the session start response; every note will be republished'
      );
    } else {
      response.existingSourceNoteHashesByVaultPath = read;
    }
  }

  const pipelineChanged = payload.pipelineChanged;
  if (pipelineChanged !== undefined && pipelineChanged !== null) {
    if (typeof pipelineChanged === 'boolean') {
      response.pipelineChanged = pipelineChanged;
    } else {
      logger.warn('Ignoring malformed "pipelineChanged" in the session start response');
    }
  }

  return response;
}

function parseSessionPayload(rawText: string): Record<string, unknown> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch (error) {
    throw new Error('Session start response is not valid JSON', { cause: error });
  }

  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error('Session start response is not a JSON object');
  }

  return parsed as Record<string, unknown>;
}

function readSessionId(payload: Record<string, unknown>): string {
  const value = payload.sessionId;
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error('Session start response carries no usable "sessionId"');
  }

  return value;
}

function readServerLimit(payload: Record<string, unknown>): number {
  const limit = readLimit(payload.maxBytesPerRequest);
  if (limit === undefined) {
    throw new Error(
      `Session start response carries no usable "maxBytesPerRequest" (${JSON.stringify(payload.maxBytesPerRequest)})`
    );
  }

  return limit;
}

/**
 * Accepte un nombre d'octets, ou une taille écrite en clair (« 8mb », « 512 kb »).
 * Rend `undefined` sur tout le reste : c'est à l'appelant d'échouer, pas à cette
 * fonction de deviner une limite qui ne serait pas celle du serveur.
 */
function readLimit(value: unknown): number | undefined {
  if (typeof value === 'number') {
    return Number.isFinite(value) && value > 0 ? Math.floor(value) : undefined;
  }

  if (typeof value !== 'string') {
    return undefined;
  }

  const match = /^(\d+(?:\.\d+)?)\s*(kb|mb)?$/i.exec(value.trim());
  if (!match) {
    return undefined;
  }

  const num = Number.parseFloat(match[1]);
  if (!Number.isFinite(num) || num <= 0) {
    return undefined;
  }

  const unit = match[2]?.toLowerCase();
  if (unit === 'mb') return Math.floor(num * 1024 * 1024);
  if (unit === 'kb') return Math.floor(num * 1024);

  return Math.floor(num);
}

/** Paths of the skipped images that the server reported as unresolved ("errors" of the reply). */
function readUnresolvedImages(rawText: string | undefined): string[] {
  if (!rawText) return [];
  try {
    const parsed = JSON.parse(rawText) as { errors?: unknown } | null;
    if (!Array.isArray(parsed?.errors)) return [];
    return parsed.errors
      .map((entry) => (entry as { assetName?: unknown } | null)?.assetName)
      .filter((name): name is string => typeof name === 'string' && name.length > 0);
  } catch {
    return [];
  }
}

function readStringArray(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }

  const entries: string[] = [];
  for (const entry of value as unknown[]) {
    if (typeof entry !== 'string') {
      return undefined;
    }
    entries.push(entry);
  }

  return entries;
}

function readStringRecord(value: unknown): Record<string, string> | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return undefined;
  }

  const record: Record<string, string> = {};
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (typeof entry !== 'string') {
      return undefined;
    }
    record[key] = entry;
  }

  return record;
}

/**
 * Incremental parser for a `text/event-stream` body: feed it the text decoded so far, get back
 * the events it completes. Reads the `event` and `data` fields, skips comment lines (`:`) and
 * the other fields, and accepts LF, CRLF or CR line ends. A CR that ends a chunk waits for the
 * next one, so a CRLF split across two chunks is not read as two line ends.
 */
function createSseParser(): (text: string) => SseEvent[] {
  let pending = '';
  let name = '';
  let data: string[] = [];

  return (text) => {
    const lines = (pending + text).split(/\r\n|\r(?!$)|\n/);
    pending = lines.pop() ?? '';

    const events: SseEvent[] = [];
    for (const line of lines) {
      if (line === '') {
        if (data.length > 0) {
          events.push({ name: name || 'message', data: data.join('\n') });
        }
        name = '';
        data = [];
        continue;
      }

      if (line.startsWith(':')) {
        continue;
      }

      const colon = line.indexOf(':');
      const field = colon === -1 ? line : line.slice(0, colon);
      const value = colon === -1 ? '' : line.slice(colon + 1).replace(/^ /, '');
      if (field === 'event') {
        name = value;
      } else if (field === 'data') {
        data.push(value);
      }
    }

    return events;
  };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}
