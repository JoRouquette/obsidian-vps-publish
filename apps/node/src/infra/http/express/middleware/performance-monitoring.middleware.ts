/**
 * Performance Monitoring Middleware for API
 * Tracks request/response metrics, memory usage, and event loop lag
 */

import type { LoggerPort } from '@core-domain';
import type { NextFunction, Request, Response } from 'express';

import { sanitizeLogUrl } from '../utils/sanitize-log-url.util';

interface PerformanceMetrics {
  requestCount: number;
  totalDurationMs: number;
  avgDurationMs: number;
  maxDurationMs: number;
  minDurationMs: number;
  bytesReceived: number;
  bytesSent: number;
  memoryUsageMB: number;
  eventLoopLagMs: number;
  slowRequestsCount: number; // Requests > 1000ms
}

interface RequestCorrelationInfo {
  uploadRunId?: string;
  sessionId?: string;
  jobId?: string;
  contentRevision?: string;
  phase?: string;
}

export class PerformanceMonitoringMiddleware {
  private requestCount = 0;
  private totalDurationMs = 0;
  private maxDurationMs = 0;
  private minDurationMs = Infinity;
  private bytesReceived = 0;
  private bytesSent = 0;
  private slowRequestsCount = 0;
  private eventLoopLagMs = 0;
  private lastEventLoopCheck = Date.now();
  private lagIntervalId: NodeJS.Timeout | null = null;

  constructor(private readonly logger?: LoggerPort) {
    // Start event loop lag monitoring
    this.startEventLoopMonitoring();
  }

  /**
   * Start monitoring event loop lag
   * Measures how long it takes for a setTimeout callback to be executed
   */
  private startEventLoopMonitoring(): void {
    const measureLag = () => {
      const now = Date.now();
      const expectedDelay = 100; // Check every 100ms
      const actualDelay = now - this.lastEventLoopCheck;
      const lag = Math.max(0, actualDelay - expectedDelay);

      // Use exponential moving average to smooth out spikes
      this.eventLoopLagMs = this.eventLoopLagMs * 0.9 + lag * 0.1;

      if (lag > 50) {
        this.logger?.warn('[PERF] Event loop lag detected', {
          lagMs: lag.toFixed(2),
          avgLagMs: this.eventLoopLagMs.toFixed(2),
        });
      }

      this.lastEventLoopCheck = now;
    };

    this.lagIntervalId = setInterval(measureLag, 100);

    // Don't keep process alive just for this timer
    if (this.lagIntervalId.unref) {
      this.lagIntervalId.unref();
    }
  }

  /**
   * Stop event loop monitoring (call on server shutdown)
   */
  stopEventLoopMonitoring(): void {
    if (this.lagIntervalId) {
      clearInterval(this.lagIntervalId);
      this.lagIntervalId = null;
    }
  }

  /**
   * Express middleware handler
   */
  handle() {
    return (req: Request, res: Response, next: NextFunction) => {
      const startTime = Date.now();
      const startMemory = process.memoryUsage().heapUsed;
      const correlation = extractRequestCorrelation(req);

      // Body bytes as sent by the client. The body is not parsed yet at this point.
      // ponytail: a chunked upload has no Content-Length and counts 0.
      const requestSize = Number(req.headers['content-length']) || 0;
      this.bytesReceived += requestSize;

      // Count what reaches the socket: send, json, static files and streams all end in write/end.
      // Registered before compression, so compressed responses count their compressed bytes.
      const countChunk = (chunk: unknown, encoding: unknown) => {
        if (typeof chunk === 'string') {
          this.bytesSent += Buffer.byteLength(
            chunk,
            typeof encoding === 'string' ? (encoding as BufferEncoding) : 'utf8'
          );
        } else if (chunk instanceof Uint8Array) {
          this.bytesSent += chunk.byteLength;
        }
      };
      const originalWrite = res.write.bind(res) as (...args: unknown[]) => boolean;
      const originalEnd = res.end.bind(res) as (...args: unknown[]) => Response;

      res.write = ((...args: unknown[]) => {
        countChunk(args[0], args[1]);
        return originalWrite(...args);
      }) as Response['write'];

      res.end = ((...args: unknown[]) => {
        countChunk(args[0], args[1]);
        return originalEnd(...args);
      }) as Response['end'];

      res.on('finish', () => {
        const duration = Date.now() - startTime;
        const endMemory = process.memoryUsage().heapUsed;
        const memoryDelta = endMemory - startMemory;

        // Update metrics
        this.requestCount++;
        this.totalDurationMs += duration;
        this.maxDurationMs = Math.max(this.maxDurationMs, duration);
        this.minDurationMs = Math.min(this.minDurationMs, duration);

        if (duration > 1000) {
          this.slowRequestsCount++;
        }

        // Log slow requests or errors
        const shouldLog = duration > 500 || res.statusCode >= 400;
        const hasCorrelation = Object.values(correlation).some((value) => value !== undefined);

        if ((shouldLog || hasCorrelation) && this.logger) {
          const logPayload = {
            method: req.method,
            url: sanitizeLogUrl(req.originalUrl),
            status: res.statusCode,
            durationMs: duration.toFixed(2),
            requestSizeBytes: requestSize,
            memoryDeltaMB: (memoryDelta / 1024 / 1024).toFixed(2),
            eventLoopLagMs: this.eventLoopLagMs.toFixed(2),
            ...correlation,
          };

          if (shouldLog) {
            this.logger.info('[PERF] Request completed', logPayload);
          } else {
            this.logger.debug('[PERF] Request completed', logPayload);
          }
        }
      });

      next();
    };
  }

  /**
   * Get current performance metrics
   */
  getMetrics(): PerformanceMetrics {
    const memUsage = process.memoryUsage();

    return {
      requestCount: this.requestCount,
      totalDurationMs: this.totalDurationMs,
      avgDurationMs: this.requestCount > 0 ? this.totalDurationMs / this.requestCount : 0,
      maxDurationMs: this.maxDurationMs === 0 ? 0 : this.maxDurationMs,
      minDurationMs: this.minDurationMs === Infinity ? 0 : this.minDurationMs,
      bytesReceived: this.bytesReceived,
      bytesSent: this.bytesSent,
      memoryUsageMB: memUsage.heapUsed / 1024 / 1024,
      eventLoopLagMs: this.eventLoopLagMs,
      slowRequestsCount: this.slowRequestsCount,
    };
  }

  /**
   * Generate a human-readable summary report
   */
  generateSummary(): string {
    const metrics = this.getMetrics();
    const memUsage = process.memoryUsage();

    const lines: string[] = ['=== API Performance Summary ==='];
    lines.push(`Total requests: ${metrics.requestCount}`);
    lines.push(`Average response time: ${metrics.avgDurationMs.toFixed(2)}ms`);
    lines.push(`Min response time: ${metrics.minDurationMs.toFixed(2)}ms`);
    lines.push(`Max response time: ${metrics.maxDurationMs.toFixed(2)}ms`);
    lines.push(`Slow requests (>1s): ${metrics.slowRequestsCount}`);
    lines.push('');
    lines.push(`Total bytes received: ${(metrics.bytesReceived / 1024 / 1024).toFixed(2)} MB`);
    lines.push(`Total bytes sent: ${(metrics.bytesSent / 1024 / 1024).toFixed(2)} MB`);
    lines.push('');
    lines.push(`Heap used: ${metrics.memoryUsageMB.toFixed(2)} MB`);
    lines.push(`Heap total: ${(memUsage.heapTotal / 1024 / 1024).toFixed(2)} MB`);
    lines.push(`External: ${(memUsage.external / 1024 / 1024).toFixed(2)} MB`);
    lines.push(`RSS: ${(memUsage.rss / 1024 / 1024).toFixed(2)} MB`);
    lines.push('');
    lines.push(`Event loop lag: ${metrics.eventLoopLagMs.toFixed(2)}ms (avg)`);

    // Warnings
    if (metrics.avgDurationMs > 500) {
      lines.push('');
      lines.push(`⚠️ WARNING: High average response time (${metrics.avgDurationMs.toFixed(2)}ms)`);
    }
    if (metrics.eventLoopLagMs > 100) {
      lines.push('');
      lines.push(`⚠️ WARNING: High event loop lag (${metrics.eventLoopLagMs.toFixed(2)}ms)`);
    }
    if (metrics.memoryUsageMB > 500) {
      lines.push('');
      lines.push(`⚠️ WARNING: High memory usage (${metrics.memoryUsageMB.toFixed(2)} MB)`);
    }

    return lines.join('\n');
  }

  /**
   * Reset all metrics (useful for testing)
   */
  reset(): void {
    this.requestCount = 0;
    this.totalDurationMs = 0;
    this.maxDurationMs = 0;
    this.minDurationMs = Infinity;
    this.bytesReceived = 0;
    this.bytesSent = 0;
    this.slowRequestsCount = 0;
    // Don't reset event loop lag as it's continuously measured
  }
}

function extractRequestCorrelation(req: Request): RequestCorrelationInfo {
  const body = isRecord(req.body) ? req.body : undefined;
  const params = isRecord(req.params) ? req.params : undefined;
  const query = isRecord(req.query) ? req.query : undefined;

  const uploadRunId = getHeaderValue(req.headers['x-upload-run-id']);
  const sessionId =
    getStringValue(params?.sessionId) ??
    getStringValue(body?.sessionId) ??
    matchPathSegment(req.originalUrl, /\/session\/([^/?]+)/);
  const jobId =
    getStringValue(params?.jobId) ??
    getStringValue(query?.jobId) ??
    getStringValue(body?.jobId) ??
    matchPathSegment(req.originalUrl, /[?&]jobId=([^&]+)/);
  const contentRevision =
    getStringValue(body?.contentRevision) ??
    getStringValue(body?.result && isRecord(body.result) ? body.result.contentRevision : undefined);

  return {
    uploadRunId,
    sessionId,
    jobId,
    contentRevision,
    phase: deriveRequestPhase(req),
  };
}

function deriveRequestPhase(req: Request): string | undefined {
  const routePath = typeof req.route?.path === 'string' ? req.route.path : undefined;
  const path = routePath ?? req.originalUrl;

  if (path.includes('/api/session/start')) return 'session_start';
  if (path.includes('/notes/upload')) return 'notes_upload';
  if (path.includes('/assets/upload')) return 'assets_upload';
  if (path.includes('/finish')) return 'session_finish';
  if (path.includes('/status')) return 'finalization_status';
  if (path.includes('/events/session/') && path.includes('/finalization')) {
    return 'finalization_events';
  }

  return undefined;
}

function getHeaderValue(value: string | string[] | undefined): string | undefined {
  if (typeof value === 'string' && value.trim().length > 0) {
    return value.trim();
  }

  if (Array.isArray(value)) {
    const first = value.find((entry) => typeof entry === 'string' && entry.trim().length > 0);
    return typeof first === 'string' ? first.trim() : undefined;
  }

  return undefined;
}

function getStringValue(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function matchPathSegment(value: string, pattern: RegExp): string | undefined {
  const match = value.match(pattern);
  return match?.[1] ? decodeURIComponent(match[1]) : undefined;
}
