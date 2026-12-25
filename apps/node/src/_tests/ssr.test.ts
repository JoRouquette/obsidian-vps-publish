/**
 * SSR (Server-Side Rendering) tests - SSR DISABLED
 *
 * Tests that SSR_ENABLED=false returns CSR fallback (static index.html).
 * See ssr-enabled.test.ts for SSR_ENABLED=true tests.
 *
 * These tests mock the Angular SSR service since actual SSR requires the Angular
 * server bundle which is not available in unit tests.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import type { NextFunction, Request, Response } from 'express';
import express from 'express';
import request from 'supertest';

// Create temp directories for tests BEFORE any mocks use them
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ssr-disabled-test-'));
const uiDir = path.join(tmpDir, 'ui');
const uiServerDir = path.join(tmpDir, 'ui-server');
const contentDir = path.join(tmpDir, 'content');
const assetsDir = path.join(tmpDir, 'assets');

fs.mkdirSync(uiDir, { recursive: true });
fs.mkdirSync(uiServerDir, { recursive: true });
fs.mkdirSync(contentDir, { recursive: true });
fs.mkdirSync(assetsDir, { recursive: true });

// Create a minimal CSR index.html (legacy fallback name)
const CSR_INDEX_HTML = `<!doctype html>
<html lang="en">
<head>
  <title>Test Site</title>
</head>
<body>
  <app-root></app-root>
</body>
</html>`;

// Write test files
fs.writeFileSync(path.join(uiDir, 'index.html'), CSR_INDEX_HTML);
fs.writeFileSync(path.join(uiDir, 'index.csr.html'), CSR_INDEX_HTML);
fs.writeFileSync(path.join(contentDir, '_manifest.json'), '{"pages":{}}');

// SSR_ENABLED is FALSE for this test file
const SSR_ENABLED = false;

// Mock the SSR service - returns CSR fallback when disabled
jest.mock('../infra/ssr/angular-ssr.service', () => ({
  createAngularSSRService: jest.fn(
    (): {
      middleware: (
        fallbackPath: string
      ) => (req: Request, res: Response, _next: NextFunction) => Promise<void>;
    } => ({
      middleware: (fallbackPath: string) => {
        return async (_req: Request, res: Response, _next: NextFunction): Promise<void> => {
          // SSR disabled - return static CSR HTML
          res.sendFile(fallbackPath);
        };
      },
    })
  ),
  AngularSSRService: jest.fn(),
}));

jest.mock('../infra/http/express/middleware/api-key-auth.middleware', () => ({
  createApiKeyAuthMiddleware: () => (_req: Request, _res: Response, next: NextFunction) => next(),
}));

jest.mock('../infra/http/express/controllers/session-controller', () => ({
  createSessionController: () => {
    const router = express.Router();
    router.get('/session/mock', (_req, res) => res.json({ ok: true }));
    return router;
  },
}));

jest.mock('../infra/config/env-config', () => ({
  EnvConfig: {
    allowedOrigins: jest.fn(() => ['*']),
    apiKey: jest.fn(() => 'secret'),
    apiKeys: jest.fn(() => []),
    assetsRoot: jest.fn(() => assetsDir),
    contentRoot: jest.fn(() => contentDir),
    revisionsEnabled: jest.fn(() => false),
    revisionsKeep: jest.fn(() => 3),
    sessionsRoot: jest.fn(() => `${contentDir}-sessions`),
    uiRoot: jest.fn(() => uiDir),
    uiServerRoot: jest.fn(() => uiServerDir),
    ssrEnabled: jest.fn(() => SSR_ENABLED),
    loggerLevel: jest.fn(() => 'error'),
    logFilePath: jest.fn(() => path.join(tmpDir, 'node.log')),
    baseUrl: jest.fn(() => 'http://localhost:3000'),
    baseUrlOrNull: jest.fn(() => undefined),
    siteName: jest.fn(() => 'Test Site'),
    author: jest.fn(() => 'Test Author'),
    repoUrl: jest.fn(() => ''),
    reportIssuesUrl: jest.fn(() => ''),
    homeWelcomeTitle: jest.fn(() => ''),
    adminApiPath: jest.fn(() => '/admin-api'),
    adminUsernameHash: jest.fn(() => ''),
    adminPasswordHash: jest.fn(() => ''),
    adminDashboardEnabled: jest.fn(() => false),
    adminLegacyStreamTokenEnabled: jest.fn(() => false),
    trustProxy: jest.fn(() => 0),
    port: jest.fn(() => 3000),
    maxActiveRequests: jest.fn(() => 100),
    maxEventLoopLagMs: jest.fn(() => 5000),
    maxMemoryUsageMB: jest.fn(() => 2048),
    maxConcurrentFinalizationJobs: jest.fn(() => 3),
    finalizationSseEnabled: jest.fn(() => true),
    maxAssetSizeBytes: jest.fn(() => 10 * 1024 * 1024),
    virusScannerEnabled: jest.fn(() => false),
    clamavHost: jest.fn(() => 'localhost'),
    clamavPort: jest.fn(() => 3310),
    clamavTimeout: jest.fn(() => 10000),
    imageOptimizationEnabled: jest.fn(() => false),
    imageConvertToWebp: jest.fn(() => true),
    imageQuality: jest.fn(() => 85),
    imageMaxWidth: jest.fn(() => 4096),
    imageMaxHeight: jest.fn(() => 4096),
    sessionLockWaitWarnSeconds: jest.fn(() => 30),
    sessionAbandonAfterHours: jest.fn(() => 0), // Purge disabled: no timer, no disk scan
    sessionPurgeIntervalMinutes: jest.fn(() => 60),
    sessionRetentionDays: jest.fn(() => 0), // Deletion disabled: no timer, no disk scan
    uploadMaxChunksPerUpload: jest.fn(() => 200),
    uploadMaxBytesPerUpload: jest.fn(() => 512 * 1024 * 1024),
    uploadMaxInflightBytesPerSession: jest.fn(() => 1024 * 1024 * 1024),
    uploadMaxInflightBytesTotal: jest.fn(() => 1024 * 1024 * 1024),
    uploadMaxDecompressedBytes: jest.fn(() => 512 * 1024 * 1024),
    finalizationHistoryMaxBytes: jest.fn(() => 0), // History rotation disabled
    publishMaxDeleteRatio: jest.fn(() => 0.5),
    backlinksMaxPerPage: jest.fn(() => 100),
  },
}));

// Import after mocks are set up
import { createApp } from '../infra/http/express/app';

describe('SSR Disabled (SSR_ENABLED=false)', () => {
  afterAll(() => {
    // Cleanup temp directories
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('returns CSR HTML with empty <app-root>', async () => {
    const { app } = createApp();
    const res = await request(app).get('/');

    expect(res.status).toBe(200);
    expect(res.text).toContain('<app-root></app-root>');
    expect(res.text).not.toContain('This content was rendered server-side');
  });

  it('returns title without SSR marker', async () => {
    const { app } = createApp();
    const res = await request(app).get('/');

    expect(res.status).toBe(200);
    expect(res.text).toContain('<title>Test Site</title>');
  });

  it('does not set SSR cache headers', async () => {
    const { app } = createApp();
    const res = await request(app).get('/');

    expect(res.status).toBe(200);
    expect(res.headers['x-ssr-cache']).toBeUndefined();
  });

  it('static assets are served normally', async () => {
    // Create a test JS file
    fs.writeFileSync(path.join(uiDir, 'main.js'), 'console.log("test");');

    const { app } = createApp();
    const res = await request(app).get('/main.js');

    expect(res.status).toBe(200);
    expect(res.text).toContain('console.log');
  });

  it('API routes are not affected', async () => {
    const { app } = createApp();
    const res = await request(app).get('/api/ping');

    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty('api');
  });

  it('falls back to index.csr.html when index.html is absent', async () => {
    fs.rmSync(path.join(uiDir, 'index.html'));
    fs.writeFileSync(
      path.join(uiDir, 'index.csr.html'),
      CSR_INDEX_HTML.replace('Test Site', 'Test Site CSR Entry')
    );

    const { app } = createApp();
    const res = await request(app).get('/leaflet-single');

    expect(res.status).toBe(200);
    expect(res.text).toContain('<title>Test Site CSR Entry</title>');
  });
});
