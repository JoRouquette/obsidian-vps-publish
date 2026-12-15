import type { LoggerPort } from '@core-domain';
import express from 'express';
import request from 'supertest';

import { PerformanceMonitoringMiddleware } from '../performance-monitoring.middleware';

interface MockResponse {
  statusCode: number;
  write: jest.Mock;
  end: jest.Mock;
  on: jest.Mock;
}

describe('PerformanceMonitoringMiddleware', () => {
  const createLogger = (): jest.Mocked<LoggerPort> =>
    ({
      child: jest.fn().mockReturnThis(),
      debug: jest.fn(),
      info: jest.fn(),
      warn: jest.fn(),
      error: jest.fn(),
    }) as unknown as jest.Mocked<LoggerPort>;

  const createResponse = (): {
    res: MockResponse;
    listeners: Record<string, () => void>;
  } => {
    const listeners: Record<string, () => void> = {};
    const res: MockResponse = {
      statusCode: 200,
      write: jest.fn().mockReturnValue(true),
      end: jest.fn().mockReturnThis(),
      on: jest.fn((event: string, callback: () => void): MockResponse => {
        listeners[event] = callback;
        return res;
      }),
    };

    return { res, listeners };
  };

  it('logs correlated publication requests with uploadRunId, sessionId, jobId, and phase', () => {
    const logger = createLogger();
    const middleware = new PerformanceMonitoringMiddleware(logger);
    const { res, listeners } = createResponse();
    const req = {
      method: 'GET',
      originalUrl:
        '/events/session/session-123/finalization?jobId=job-456&token=signed-token&view=live',
      headers: {
        'x-upload-run-id': 'run-123',
      },
      body: {},
      params: { sessionId: 'session-123' },
      query: { jobId: 'job-456', token: 'signed-token', view: 'live' },
      route: { path: '/events/session/:sessionId/finalization' },
    } as any;
    const next = jest.fn();

    middleware.handle()(req, res as any, next);
    listeners.finish();

    expect(next).toHaveBeenCalled();
    expect(logger.debug).toHaveBeenCalledWith(
      '[PERF] Request completed',
      expect.objectContaining({
        uploadRunId: 'run-123',
        sessionId: 'session-123',
        jobId: 'job-456',
        phase: 'finalization_events',
        url: '/events/session/session-123/finalization?jobId=job-456&token=%5Bredacted%5D&view=live',
      })
    );
    expect(logger.debug).not.toHaveBeenCalledWith(
      '[PERF] Request completed',
      expect.objectContaining({
        url: expect.stringContaining('signed-token'),
      })
    );

    middleware.stopEventLoopMonitoring();
  });

  describe('byte counts', () => {
    // Placed before the body parser and the routes, as in app.ts.
    const buildApp = (middleware: PerformanceMonitoringMiddleware) => {
      const app = express();
      app.use(middleware.handle());
      app.use(express.json());
      app.get('/text', (_req, res) => res.send('éééé'));
      app.get('/json', (_req, res) => res.json({ value: 'ééé' }));
      app.get('/buffer', (_req, res) => res.send(Buffer.alloc(10)));
      app.get('/stream', (_req, res) => {
        res.write('ab');
        res.end('cé');
      });
      app.post('/upload', (_req, res) => res.status(204).end());
      return app;
    };

    let middleware: PerformanceMonitoringMiddleware;

    beforeEach(() => {
      middleware = new PerformanceMonitoringMiddleware(createLogger());
    });

    afterEach(() => middleware.stopEventLoopMonitoring());

    it.each([
      ['/text', Buffer.byteLength('éééé')],
      ['/json', Buffer.byteLength(JSON.stringify({ value: 'ééé' }))],
      ['/buffer', 10],
      ['/stream', Buffer.byteLength('abcé')],
    ])('counts the bytes of the body sent by %s once', async (route, bytes) => {
      await request(buildApp(middleware)).get(route).expect(200);

      expect(middleware.getMetrics().bytesSent).toBe(bytes);
    });

    it('counts the bytes of the body received', async () => {
      const body = JSON.stringify({ text: 'éééééé' });

      await request(buildApp(middleware))
        .post('/upload')
        .set('Content-Type', 'application/json')
        .send(body)
        .expect(204);

      expect(middleware.getMetrics().bytesReceived).toBe(Buffer.byteLength(body));
    });
  });
});
