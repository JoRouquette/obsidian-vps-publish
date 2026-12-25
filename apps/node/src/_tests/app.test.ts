import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import express from 'express';
import request from 'supertest';

jest.mock('../infra/http/express/middleware/api-key-auth.middleware', () => ({
  createApiKeyAuthMiddleware: jest.fn(() => (_req: any, _res: any, next: any) => next()),
}));

// Kept to reach the stream ticket service createApp builds and hands the session controller.
const mockSessionControllerDeps: { current?: { finalizationStreamAuth: FinalizationStreamAuth } } =
  {};

jest.mock('../infra/http/express/controllers/session-controller', () => ({
  createSessionController: (deps: { finalizationStreamAuth: FinalizationStreamAuth }) => {
    mockSessionControllerDeps.current = deps;
    const router = express.Router();
    router.get('/session/mock', (_req, res) => res.json({ ok: true }));
    return router;
  },
}));

jest.mock('../infra/filesystem/file-system-session.repository', () => {
  const actual = jest.requireActual('../infra/filesystem/file-system-session.repository');
  return {
    ...actual,
    FileSystemSessionRepository: jest.fn(
      (root: string) => new actual.FileSystemSessionRepository(root)
    ),
  };
});

jest.mock('../infra/config/env-config', () => ({
  EnvConfig: {
    allowedOrigins: jest.fn(() => ['*']),
    apiKey: jest.fn(() => 'secret'),
    apiKeys: jest.fn(() => []),
    assetsRoot: jest.fn(() => './tmp/assets'),
    contentRoot: jest.fn(() => './tmp/content'),
    revisionsEnabled: jest.fn(() => false),
    revisionsKeep: jest.fn(() => 3),
    sessionsRoot: jest.fn(() => './tmp/sessions'),
    uiRoot: jest.fn(() => './tmp/ui'),
    uiServerRoot: jest.fn(() => './tmp/ui-server'),
    ssrEnabled: jest.fn(() => false),
    loggerLevel: jest.fn(() => 'debug'),
    logFilePath: jest.fn(() => './tmp/node.log'),
    baseUrl: jest.fn(() => 'http://localhost:4200'),
    baseUrlOrNull: jest.fn(() => undefined),
    siteName: jest.fn(() => 'Site'),
    author: jest.fn(() => 'Author'),
    repoUrl: jest.fn(() => 'http://repo'),
    reportIssuesUrl: jest.fn(() => 'http://issues'),
    homeWelcomeTitle: jest.fn(() => 'Welcome'),
    adminApiPath: jest.fn(() => '/admin-api'),
    adminUsernameHash: jest.fn(() => ''),
    adminPasswordHash: jest.fn(() => ''),
    adminSessionSecret: jest.fn(() => undefined),
    adminDashboardEnabled: jest.fn(() => false),
    adminRevokedTokensFile: jest.fn(() => undefined),
    adminBearerScriptsEnabled: jest.fn(() => false),
    adminLegacyStreamTokenEnabled: jest.fn(() => false),
    adminSecureCookie: jest.fn(() => false),
    trustProxy: jest.fn(() => 0),
    port: jest.fn(() => 3000),
    maxActiveRequests: jest.fn(() => 100),
    maxEventLoopLagMs: jest.fn(() => 5000),
    maxMemoryUsageMB: jest.fn(() => 2048),
    maxConcurrentFinalizationJobs: jest.fn(() => 3),
    finalizationSseEnabled: jest.fn(() => true),
    maxAssetSizeBytes: jest.fn(() => 10 * 1024 * 1024), // 10MB
    virusScannerEnabled: jest.fn(() => false), // Disable scanner in tests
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
    publishMaxDeleteRatio: jest.fn(() => 0.5),
    backlinksMaxPerPage: jest.fn(() => 100),
    uploadMaxChunksPerUpload: jest.fn(() => 200),
    uploadMaxBytesPerUpload: jest.fn(() => 512 * 1024 * 1024),
    uploadMaxInflightBytesPerSession: jest.fn(() => 1024 * 1024 * 1024),
    uploadMaxInflightBytesTotal: jest.fn(() => 1024 * 1024 * 1024),
    uploadMaxDecompressedBytes: jest.fn(() => 512 * 1024 * 1024),
    finalizationHistoryMaxBytes: jest.fn(() => 0), // History rotation disabled
  },
}));

import { hashAdminSecret } from '../infra/admin/admin-credential.util';
import { AdminSessionTokenService } from '../infra/admin/admin-session-token.service';
import { EnvConfig } from '../infra/config/env-config';
import { FileSystemSessionRepository } from '../infra/filesystem/file-system-session.repository';
import { createApp } from '../infra/http/express/app';
import { type FinalizationStreamAuth } from '../infra/http/express/controllers/finalization-events.controller';
import { FinalizationStreamTokenService } from '../infra/http/express/finalization-stream-token.service';
import { readFirstChunk } from './helpers/read-first-chunk';

describe('createApp', () => {
  it('mounts routes and public config', async () => {
    const createdIntervals: Array<{ unref: jest.Mock }> = [];
    const setIntervalSpy = jest.spyOn(global, 'setInterval').mockImplementation(((
      ..._args: Parameters<typeof setInterval>
    ) => {
      const interval = { unref: jest.fn() };
      createdIntervals.push(interval);
      return interval as unknown as NodeJS.Timeout;
    }) as typeof setInterval);

    const { app } = createApp();
    try {
      const apiRes = await request(app).get('/api/ping');
      expect(apiRes.status).toBe(200);

      const cfgRes = await request(app).get('/public-config');
      expect(cfgRes.status).toBe(200);
      expect(cfgRes.body.baseUrl).toBe('http://localhost:4200');
      expect(cfgRes.body.siteName).toBe('Site');
      expect(cfgRes.body.adminDashboardEnabled).toBe(false);

      expect(setIntervalSpy).toHaveBeenCalled();
      expect(createdIntervals.length).toBeGreaterThan(0);
      createdIntervals.forEach((interval) => {
        expect(interval.unref).toHaveBeenCalledTimes(1);
      });
    } finally {
      setIntervalSpy.mockRestore();
    }
  });

  describe('/assets dot entries', () => {
    beforeAll(async () => {
      for (const folder of ['.staging', '.revisions']) {
        const target = path.join(EnvConfig.assetsRoot(), folder, 'x');
        await fs.mkdir(target, { recursive: true });
        await fs.writeFile(path.join(target, 'hidden.txt'), 'hidden');
      }
      await fs.writeFile(path.join(EnvConfig.assetsRoot(), 'witness.txt'), 'witness');
    });

    // Without it, a static handler that serves nothing would pass the cases below.
    it('serves a regular file', async () => {
      const { app } = createApp();

      const res = await request(app).get('/assets/witness.txt');

      expect(res.text).toBe('witness');
    });

    it.each([
      '/assets/.staging/x/hidden.txt',
      '/assets/.revisions/x/hidden.txt',
      '/assets/%2Estaging/x/hidden.txt',
    ])('does not serve %s', async (url) => {
      const { app } = createApp();

      const res = await request(app).get(url);

      expect(res.text).not.toBe('hidden');
    });
  });

  // Rendered notes opened directly as a top-level document must not run any
  // residual script with the site origin.
  describe('/content security headers', () => {
    beforeAll(async () => {
      const root = EnvConfig.contentRoot();
      await fs.mkdir(root, { recursive: true });
      await fs.writeFile(path.join(root, 'csp-page.html'), '<p>page</p>');
      await fs.writeFile(path.join(root, '_manifest.json'), '{}');
    });

    it('sends a sandboxing CSP and nosniff on HTML content', async () => {
      const { app } = createApp();

      const res = await request(app).get('/content/csp-page.html');

      expect(res.status).toBe(200);
      expect(res.headers['content-security-policy']).toBe(
        "default-src 'none'; img-src https: data:; style-src 'unsafe-inline'; sandbox"
      );
      expect(res.headers['x-content-type-options']).toBe('nosniff');
      expect(res.headers['cache-control']).toBe('public, max-age=300, must-revalidate');
    });

    it('does not send them on the manifest', async () => {
      const { app } = createApp();

      const res = await request(app).get('/content/_manifest.json');

      expect(res.status).toBe(200);
      expect(res.headers['content-security-policy']).toBeUndefined();
      expect(res.headers['x-content-type-options']).toBeUndefined();
    });
  });

  // Session JSON files carry session ids and counters: they must not live under the
  // statically served content root.
  describe('session data is not exposed on /content', () => {
    beforeAll(async () => {
      await fs.mkdir(EnvConfig.contentRoot(), { recursive: true });
      await fs.writeFile(path.join(EnvConfig.contentRoot(), 'witness.json'), '{"witness":true}');

      const staging = path.join(EnvConfig.contentRoot(), '.staging', 'leak-session', '_raw-notes');
      await fs.mkdir(staging, { recursive: true });
      await fs.writeFile(path.join(staging, 'note.json'), '{"content":"raw note"}');

      const sessionNotes = path.join(
        EnvConfig.contentRoot(),
        '.session-notes',
        'leak-session',
        '_raw-notes'
      );
      await fs.mkdir(sessionNotes, { recursive: true });
      await fs.writeFile(path.join(sessionNotes, 'note.json'), '{"content":"stored raw note"}');
    });

    it('stores sessions in a root that is neither the content root nor inside it', () => {
      (FileSystemSessionRepository as unknown as jest.Mock).mockClear();

      createApp();

      expect(FileSystemSessionRepository).toHaveBeenCalledTimes(1);
      const usedRoot = path.resolve(
        (FileSystemSessionRepository as unknown as jest.Mock).mock.calls[0][0]
      );
      const contentRoot = path.resolve(EnvConfig.contentRoot());
      expect(usedRoot).toBe(path.resolve(EnvConfig.sessionsRoot()));
      expect(usedRoot).not.toBe(contentRoot);
      expect(usedRoot.startsWith(contentRoot + path.sep)).toBe(false);
    });

    it('does not serve the raw staging notes on /content', async () => {
      const { app } = createApp();

      // Witness: a regular file of the content root is served, so the static handler is live.
      const witness = await request(app).get('/content/witness.json');
      expect(witness.status).toBe(200);

      const res = await request(app).get('/content/.staging/leak-session/_raw-notes/note.json');

      expect(res.status).not.toBe(200);
      expect(res.text).not.toContain('raw note');
    });

    it('does not serve the stored raw notes of a session on /content', async () => {
      const { app } = createApp();

      const witness = await request(app).get('/content/witness.json');
      expect(witness.status).toBe(200);

      const res = await request(app).get(
        '/content/.session-notes/leak-session/_raw-notes/note.json'
      );

      expect(res.status).not.toBe(200);
      expect(res.text).not.toContain('stored raw note');
    });
  });

  // Uploaded files are served from the site origin: anything that can run script when opened
  // as a top-level document must be sandboxed, and nothing may be MIME-sniffed.
  describe('/assets security headers', () => {
    const sandboxCsp = "default-src 'none'; style-src 'unsafe-inline'; sandbox";

    beforeAll(async () => {
      const root = EnvConfig.assetsRoot();
      await fs.mkdir(root, { recursive: true });
      await fs.writeFile(path.join(root, 'x.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>');
      await fs.writeFile(path.join(root, 'x.SVG'), '<svg xmlns="http://www.w3.org/2000/svg"/>');
      await fs.writeFile(path.join(root, 'x.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
      await fs.writeFile(path.join(root, 'notes.txt'), 'hello');
      await fs.writeFile(path.join(root, 'page.html'), '<script>alert(1)</script>');
    });

    it.each(['x.svg', 'x.SVG', 'notes.txt', 'page.html'])(
      'sandboxes /assets/%s and disables sniffing',
      async (name) => {
        const { app } = createApp();

        const res = await request(app).get(`/assets/${name}`);

        expect(res.status).toBe(200);
        expect(res.headers['content-security-policy']).toBe(sandboxCsp);
        expect(res.headers['x-content-type-options']).toBe('nosniff');
      }
    );

    it('disables sniffing but adds no CSP on an inert raster image', async () => {
      const { app } = createApp();

      const res = await request(app).get('/assets/x.png');

      expect(res.status).toBe(200);
      expect(res.headers['content-security-policy']).toBeUndefined();
      expect(res.headers['x-content-type-options']).toBe('nosniff');
    });
  });

  describe('admin dashboard wiring', () => {
    const ADMIN_USER = 'admin';
    const ADMIN_PASSWORD = 'integration-password';
    const summaryPath = '/admin-api/summary';

    beforeEach(() => {
      (EnvConfig.adminDashboardEnabled as jest.Mock).mockReturnValue(true);
      (EnvConfig.adminUsernameHash as jest.Mock).mockReturnValue(hashAdminSecret(ADMIN_USER));
      (EnvConfig.adminPasswordHash as jest.Mock).mockReturnValue(hashAdminSecret(ADMIN_PASSWORD));
    });

    afterEach(() => {
      (EnvConfig.adminDashboardEnabled as jest.Mock).mockReturnValue(false);
      (EnvConfig.adminUsernameHash as jest.Mock).mockReturnValue('');
      (EnvConfig.adminPasswordHash as jest.Mock).mockReturnValue('');
      (EnvConfig.adminSessionSecret as jest.Mock).mockReturnValue(undefined);
      (EnvConfig.adminBearerScriptsEnabled as jest.Mock).mockReturnValue(false);
      (EnvConfig.adminSecureCookie as jest.Mock).mockReturnValue(false);
    });

    /** Se connecte et renvoie la paire `admin_session=<jeton>` à repasser en en-tête Cookie. */
    async function login(app: express.Express): Promise<string> {
      const res = await request(app)
        .post('/admin-api/login')
        .send({ user: ADMIN_USER, mdp: ADMIN_PASSWORD });
      expect(res.status).toBe(200);
      const cookies = ([] as string[]).concat(res.headers['set-cookie'] ?? []);
      const cookie = cookies.find((c) => c.startsWith('admin_session='));
      expect(cookie).toBeDefined();
      return (cookie as string).split(';')[0];
    }

    it('rejects an admin route without a session', async () => {
      const { app } = createApp();

      const res = await request(app).get(summaryPath);

      expect(res.status).toBe(401);
    });

    it('sets the session cookie on the admin API path, without the token in the body', async () => {
      const { app } = createApp();

      const res = await request(app)
        .post('/admin-api/login')
        .send({ user: ADMIN_USER, mdp: ADMIN_PASSWORD });

      expect(res.body.token).toBeUndefined();
      const cookie = ([] as string[]).concat(res.headers['set-cookie'] ?? []).join('\n');
      expect(cookie).toMatch(/admin_session=[^;]+;.*Path=\/admin-api;.*HttpOnly/);
      expect(cookie).toMatch(/SameSite=Strict/);
      expect(cookie).not.toMatch(/Secure/);
    });

    it('marks the session cookie Secure when EnvConfig requires it', async () => {
      (EnvConfig.adminSecureCookie as jest.Mock).mockReturnValue(true);
      const { app } = createApp();

      const res = await request(app)
        .post('/admin-api/login')
        .send({ user: ADMIN_USER, mdp: ADMIN_PASSWORD });

      expect(([] as string[]).concat(res.headers['set-cookie'] ?? []).join('\n')).toMatch(/Secure/);
    });

    it('lets the session cookie through the admin middleware', async () => {
      const { app } = createApp();
      const cookie = await login(app);

      const res = await request(app).get(summaryPath).set('Cookie', cookie);

      expect(res.status).not.toBe(401);
    });

    it('refuses a modifying admin request through the cookie without the CSRF header', async () => {
      const { app } = createApp();
      const cookie = await login(app);

      const refused = await request(app)
        .post('/admin-api/logs/rotate')
        .set('Cookie', cookie)
        .send({});
      const accepted = await request(app)
        .post('/admin-api/logs/rotate')
        .set('Cookie', cookie)
        .set('X-Admin-CSRF', '1')
        .send({});

      expect(refused.status).toBe(403);
      expect(accepted.status).not.toBe(403);
      expect(accepted.status).not.toBe(401);
    });

    it('refuses the session once it is logged out', async () => {
      const { app } = createApp();
      const cookie = await login(app);

      const logout = await request(app)
        .post('/admin-api/logout')
        .set('Cookie', cookie)
        .set('X-Admin-CSRF', '1');
      const after = await request(app).get(summaryPath).set('Cookie', cookie);

      expect(logout.status).toBe(204);
      expect(after.status).toBe(401);
    });

    it('refuses a bearer token by default', async () => {
      const { app } = createApp();
      const token = (await login(app)).split('=')[1];

      const res = await request(app).get(summaryPath).set('Authorization', `Bearer ${token}`);

      expect(res.status).toBe(401);
    });

    it('accepts a bearer token from login when ADMIN_BEARER_SCRIPTS_ENABLED is set', async () => {
      (EnvConfig.adminBearerScriptsEnabled as jest.Mock).mockReturnValue(true);
      const { app } = createApp();
      const loginRes = await request(app)
        .post('/admin-api/login')
        .send({ user: ADMIN_USER, mdp: ADMIN_PASSWORD });
      const token = loginRes.body.token as string;

      const res = await request(app).get(summaryPath).set('Authorization', `Bearer ${token}`);

      expect(token.length).toBeGreaterThan(0);
      expect(res.status).not.toBe(401);
    });

    describe('with revisions enabled', () => {
      let root: string;
      const previousRoots = {
        content: (EnvConfig.contentRoot as jest.Mock).getMockImplementation(),
        assets: (EnvConfig.assetsRoot as jest.Mock).getMockImplementation(),
      };

      beforeEach(async () => {
        root = await fs.mkdtemp(path.join(os.tmpdir(), 'app-revisions-'));
        const content = path.join(root, 'content');
        await fs.mkdir(path.join(content, '.hidden'), { recursive: true });
        await fs.writeFile(path.join(content, 'page.html'), '<p>page</p>');
        await fs.writeFile(path.join(content, '_manifest.json'), '{"pages":[]}');
        await fs.writeFile(path.join(content, '.hidden', 'note.json'), '{"hidden":true}');
        (EnvConfig.revisionsEnabled as jest.Mock).mockReturnValue(true);
        (EnvConfig.contentRoot as jest.Mock).mockReturnValue(content);
        (EnvConfig.assetsRoot as jest.Mock).mockReturnValue(path.join(root, 'assets'));
      });

      afterEach(async () => {
        (EnvConfig.revisionsEnabled as jest.Mock).mockReturnValue(false);
        (EnvConfig.contentRoot as jest.Mock).mockImplementation(previousRoots.content!);
        (EnvConfig.assetsRoot as jest.Mock).mockImplementation(previousRoots.assets!);
        await fs.rm(root, { recursive: true, force: true });
      });

      it('serves the current revision on the public route', async () => {
        const { app } = createApp();

        const res = await request(app).get('/content/page.html');

        expect(res.status).toBe(200);
        expect(res.text).toBe('<p>page</p>');
      });

      it('shows a revision only to the administrator, sandboxed and never cached', async () => {
        const { app } = createApp();
        expect((await request(app).get('/admin-api/revisions')).status).toBe(401);
        const cookie = await login(app);

        const list = await request(app).get('/admin-api/revisions').set('Cookie', cookie);
        expect(list.body.revisions).toHaveLength(1);
        const revision = `/admin-api/revisions/${list.body.revisions[0].revision}`;
        const anonymous = await request(app).get(`${revision}/content/page.html`);
        const page = await request(app).get(`${revision}/content/page.html`).set('Cookie', cookie);
        const hidden = await request(app)
          .get(`${revision}/content/.hidden/note.json`)
          .set('Cookie', cookie);
        const rollback = await request(app).post(`${revision}/rollback`).set('Cookie', cookie);

        expect(anonymous.status).toBe(401);
        expect(page.status).toBe(200);
        expect(page.headers['content-security-policy']).toContain('sandbox');
        expect(page.headers['cache-control']).toBe('no-store');
        expect(hidden.text).not.toContain('"hidden":true');
        expect(rollback.status).toBe(403);
      });
    });

    describe('with a configured session secret', () => {
      const SECRET = 'integration-session-secret-0123456789';
      const OTHER_SECRET = 'another-session-secret-9876543210-xyz';

      it('accepts, on a second app with the same secret, a session issued by the first', async () => {
        (EnvConfig.adminSessionSecret as jest.Mock).mockReturnValue(SECRET);
        const cookie = await login(createApp().app);

        const res = await request(createApp().app).get(summaryPath).set('Cookie', cookie);

        expect(res.status).not.toBe(401);
      });

      it('refuses, on a second app with another secret, a session issued by the first', async () => {
        (EnvConfig.adminSessionSecret as jest.Mock).mockReturnValue(SECRET);
        const cookie = await login(createApp().app);
        (EnvConfig.adminSessionSecret as jest.Mock).mockReturnValue(OTHER_SECRET);

        const res = await request(createApp().app).get(summaryPath).set('Cookie', cookie);

        expect(res.status).toBe(401);
      });
    });

    it('does not accept a token signed with a key derived from the hashes alone', async () => {
      const { app } = createApp();
      const forged = new AdminSessionTokenService(
        `${EnvConfig.adminUsernameHash()}:${EnvConfig.adminPasswordHash()}`
      ).createToken().token;

      const res = await request(app).get(summaryPath).set('Cookie', `admin_session=${forged}`);

      expect(res.status).toBe(401);
    });
  });

  // compression() sits in front of every route. Without the SSE exclusion that
  // createApp wires in, a client sending Accept-Encoding receives nothing: the
  // first event stays in the compression buffer.
  it('delivers the first server-sent event uncompressed to a client that accepts gzip', async () => {
    const setIntervalSpy = jest
      .spyOn(global, 'setInterval')
      .mockImplementation(
        ((..._args: Parameters<typeof setInterval>) =>
          ({ unref: jest.fn() }) as unknown as NodeJS.Timeout) as typeof setInterval
      );
    const clearIntervalSpy = jest.spyOn(global, 'clearInterval').mockImplementation(() => {});

    const { app } = createApp();
    const server = app.listen(0);
    try {
      await new Promise<void>((resolve) => server.once('listening', () => resolve()));

      const first = await readFirstChunk(
        server,
        '/events/content',
        { Accept: 'text/event-stream', 'Accept-Encoding': 'gzip, deflate, br' },
        { until: '"type":"connected"' }
      );

      expect(first.contentEncoding).toBeUndefined();
      expect(first.body).toContain('"type":"connected"');
    } finally {
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      setIntervalSpy.mockRestore();
      clearIntervalSpy.mockRestore();
    }
  });

  // The backpressure middleware is safe by default: without the authorizer that
  // createApp wires in, the finalization stream is shed like any request and no
  // unit test notices. With a full quota, only this wiring lets the stream
  // through.
  describe('finalization stream under a full request quota', () => {
    const streamPath = '/events/session/session-1/finalization';

    async function requestStream(
      credential: (auth: FinalizationStreamAuth) => { ticket?: string; queryToken?: string }
    ) {
      (EnvConfig.maxActiveRequests as jest.Mock).mockReturnValueOnce(0);
      const setIntervalSpy = jest
        .spyOn(global, 'setInterval')
        .mockImplementation(
          ((..._args: Parameters<typeof setInterval>) =>
            ({ unref: jest.fn() }) as unknown as NodeJS.Timeout) as typeof setInterval
        );

      try {
        const { app } = createApp();
        const { ticket, queryToken } = credential(
          mockSessionControllerDeps.current!.finalizationStreamAuth
        );
        const query = queryToken ? `&token=${queryToken}` : '';
        const req = request(app)
          .get(`${streamPath}?jobId=job-1${query}`)
          .set('Accept', 'text/event-stream');
        return await (ticket ? req.set('Authorization', `Bearer ${ticket}`) : req);
      } finally {
        setIntervalSpy.mockRestore();
      }
    }

    // Same secret derivation as createApp, from the mocked API key.
    const legacyToken = () =>
      new FinalizationStreamTokenService('secret:finalization-sse').createToken(
        'session-1',
        'job-1'
      ).token;

    it('lets a stream with a valid ticket reach the stream handler', async () => {
      const res = await requestStream(({ tickets }) => ({
        ticket: tickets.issue('session-1', 'job-1').ticket,
      }));

      expect(res.status).toBe(404);
      expect(res.body.error).toBe('job_not_found');
    });

    it('sheds a stream with a forged ticket', async () => {
      const res = await requestStream(() => ({ ticket: 'not-a-ticket' }));

      expect(res.status).toBe(429);
      expect(res.body.cause).toBe('active_requests');
    });

    it('sheds a stream with a legacy query token by default', async () => {
      const res = await requestStream(() => ({ queryToken: legacyToken() }));

      expect(res.status).toBe(429);
    });

    it('lets a legacy query token through when ADMIN_LEGACY_STREAM_TOKEN is set', async () => {
      (EnvConfig.adminLegacyStreamTokenEnabled as jest.Mock).mockReturnValueOnce(true);

      const res = await requestStream(() => ({ queryToken: legacyToken() }));

      expect(res.status).toBe(404);
      expect(res.body.error).toBe('job_not_found');
    });
  });

  // The plugin opens the stream with fetch and an Authorization header, which
  // makes the browser send a preflight first. The global CORS middleware answers
  // every OPTIONS before routing, so createApp must let this route answer its own.
  describe('per-client publication keys', () => {
    it('accepts a key from API_KEYS when API_KEY is not set', async () => {
      const hash = createHash('sha256').update('client-key').digest('hex');
      (EnvConfig.apiKey as jest.Mock).mockReturnValue('');
      (EnvConfig.apiKeys as jest.Mock).mockReturnValueOnce([{ id: 'laptop', hash }]);
      // The auth middleware is mocked for this file: restore it to check how createApp wires it.
      const middlewarePath = '../infra/http/express/middleware/api-key-auth.middleware';
      (
        jest.requireMock(middlewarePath).createApiKeyAuthMiddleware as jest.Mock
      ).mockImplementationOnce(jest.requireActual(middlewarePath).createApiKeyAuthMiddleware);
      const { app } = createApp();
      (EnvConfig.apiKey as jest.Mock).mockReturnValue('secret');

      const accepted = await request(app).get('/api/ping').set('x-api-key', 'client-key');
      const refused = await request(app).get('/api/ping').set('x-api-key', 'another-key');

      expect(accepted.status).toBe(200);
      expect(refused.status).toBe(403);
    });
  });

  describe('finalization stream preflight', () => {
    const preflight = async (path: string, origin: string) => {
      (EnvConfig.allowedOrigins as jest.Mock).mockReturnValueOnce([]);
      const { app } = createApp();
      return request(app)
        .options(path)
        .set('Origin', origin)
        .set('Access-Control-Request-Method', 'GET')
        .set('Access-Control-Request-Headers', 'authorization');
    };

    it('lets the Obsidian origin send the Authorization header to the stream', async () => {
      const res = await preflight('/events/session/session-1/finalization', 'app://obsidian.md');

      expect(res.status).toBe(204);
      expect(res.headers['access-control-allow-origin']).toBe('app://obsidian.md');
      expect(res.headers['access-control-allow-headers']).toMatch(/\bauthorization\b/i);
      expect(res.headers['access-control-allow-methods']).toBe('GET');
      expect(res.headers['access-control-allow-credentials']).toBeUndefined();
    });

    it('answers the preflight before load shedding can refuse it', async () => {
      (EnvConfig.maxActiveRequests as jest.Mock).mockReturnValueOnce(0);

      const res = await preflight('/events/session/session-1/finalization', 'app://obsidian.md');

      expect(res.status).toBe(204);
    });

    it('does not extend the Obsidian allowance to other routes', async () => {
      const res = await preflight(
        '/api/session/session-1/finalization/ticket',
        'app://obsidian.md'
      );

      expect(res.headers['access-control-allow-origin']).toBeUndefined();
    });
  });
});
