import { randomBytes, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import {
  AbortSessionHandler,
  CreateSessionHandler,
  FinishSessionHandler,
  UploadAssetsHandler,
  UploadNotesHandler,
} from '@core-application';
import { NoteHashService } from '@core-application/publishing/services/note-hash.service';
import { type LoggerPort, type Manifest } from '@core-domain';
import compression from 'compression';
import express from 'express';

import { AdminDashboardService } from '../../admin/admin-dashboard.service';
import { AdminRuntimeControlService } from '../../admin/admin-runtime-control.service';
import { deriveAdminSessionKey } from '../../admin/admin-session-key';
import { AdminSessionTokenService } from '../../admin/admin-session-token.service';
import { EnvConfig } from '../../config/env-config';
import { ContentVersionService } from '../../content-version/content-version.service';
import { AssetsFileSystemStorage } from '../../filesystem/assets-file-system.storage';
import { FileSystemSessionRepository } from '../../filesystem/file-system-session.repository';
import { removeLegacySessionFiles } from '../../filesystem/legacy-session-cleanup';
import { ManifestFileSystem } from '../../filesystem/manifest-file-system';
import { NotesFileSystemStorage } from '../../filesystem/notes-file-system.storage';
import { publishedRoots } from '../../filesystem/published-roots';
import { RevisionStore } from '../../filesystem/revision-store';
import { SessionNotesFileStorage } from '../../filesystem/session-notes-file.storage';
import { StagingManager } from '../../filesystem/staging-manager';
import { UuidIdGenerator } from '../../id/uuid-id.generator';
import { NoopImageOptimizer, SharpImageOptimizer } from '../../image';
import { CalloutRendererService } from '../../markdown/callout-renderer.service';
import { MarkdownItRenderer } from '../../markdown/markdown-it.renderer';
import { ClamAVAssetScanner } from '../../security/clamav-asset-scanner';
import { NoopAssetScanner } from '../../security/noop-asset-scanner';
import { KeyedMutex } from '../../sessions/keyed-mutex';
import { SessionFinalizationJobService } from '../../sessions/session-finalization-job.service';
import { SessionFinalizerService } from '../../sessions/session-finalizer.service';
import { SessionRetentionService } from '../../sessions/session-retention.service';
import { createAngularSSRService } from '../../ssr/angular-ssr.service';
import { AssetHashService } from '../../utils/asset-hash.service';
import { MANIFEST_MIGRATIONS, readVersioned } from '../../utils/schema-version.util';
import { FileTypeAssetValidator } from '../../validation/file-type-asset-validator';
import { createAdminAuthController } from './controllers/admin-auth.controller';
import { createAdminDashboardController } from './controllers/admin-dashboard.controller';
import { createAdminRevisionsController } from './controllers/admin-revisions.controller';
import { createContentVersionController } from './controllers/content-version.controller';
import {
  createFinalizationEventsController,
  createFinalizationStreamAuthorizer,
  type FinalizationStreamAuth,
  finalizationStreamPreflight,
} from './controllers/finalization-events.controller';
import { createHealthCheckController } from './controllers/health-check.controller';
import { createMaintenanceController } from './controllers/maintenance-controller';
import { createPingController } from './controllers/ping.controller';
import { createSeoController } from './controllers/seo.controller';
import { createSessionController } from './controllers/session-controller';
import { FinalizationStreamTicketService } from './finalization-stream-ticket.service';
import { FinalizationStreamTokenService } from './finalization-stream-token.service';
import { createAdminTokenAuthMiddleware } from './middleware/admin-token-auth.middleware';
import { createApiKeyAuthMiddleware } from './middleware/api-key-auth.middleware';
import { BackpressureMiddleware } from './middleware/backpressure.middleware';
import { ChunkedUploadMiddleware } from './middleware/chunked-upload.middleware';
import { shouldCompress } from './middleware/compression-filter';
import { createCorsMiddleware } from './middleware/cors.middleware';
import { createMaintenanceModeMiddleware } from './middleware/maintenance-mode.middleware';
import { PerformanceMonitoringMiddleware } from './middleware/performance-monitoring.middleware';
import { createRedirectMiddleware } from './middleware/redirect.middleware';
import { RequestCorrelationMiddleware } from './middleware/request-correlation.middleware';
import {
  applyNosniffHeader,
  applySandboxHeaders,
  ASSET_SANDBOX_CSP,
  CONTENT_SANDBOX_CSP,
  isInertAssetPath,
} from './security-headers';
import { serveCurrentRoot } from './serve-current-root';
import { sanitizeLogUrl } from './utils/sanitize-log-url.util';

export const BYTES_LIMIT = process.env.MAX_REQUEST_SIZE || '50mb';

export function createApp(rootLogger?: LoggerPort) {
  const app = express();

  // Number of trusted reverse-proxy hops (TRUST_PROXY, default 0): sets what req.ip is.
  app.set('trust proxy', EnvConfig.trustProxy());

  // Initialize request correlation (must be first for request ID generation)
  const requestCorrelation = new RequestCorrelationMiddleware(rootLogger);
  app.use(requestCorrelation.handle());

  // Initialize backpressure protection (before performance monitoring)
  const backpressure = new BackpressureMiddleware(
    {
      maxEventLoopLagMs: EnvConfig.maxEventLoopLagMs(),
      maxMemoryUsageMB: EnvConfig.maxMemoryUsageMB(),
      maxActiveRequests: EnvConfig.maxActiveRequests(),
    },
    rootLogger
  );
  // Before backpressure, so that load shedding cannot refuse the stream preflight, and before the
  // global CORS, which answers every OPTIONS: the stream route answers its own.
  app.use(finalizationStreamPreflight);
  app.use(backpressure.handle());

  // Initialize performance monitoring
  const perfMonitor = new PerformanceMonitoringMiddleware(rootLogger);
  app.use(perfMonitor.handle());

  // Compress responses above 1 KB, except server-sent events
  app.use(
    compression({
      level: 6, // Balance between speed and compression ratio
      threshold: 1024, // Only compress responses > 1KB
      filter: shouldCompress,
    })
  );

  // Optimize JSON parsing
  app.use(
    express.json({
      limit: BYTES_LIMIT,
      strict: true, // Only parse objects and arrays
    })
  );

  // Disable X-Powered-By header for security
  app.disable('x-powered-by');

  app.use(createCorsMiddleware(EnvConfig.allowedOrigins()));
  const apiKeyMiddleware = createApiKeyAuthMiddleware(
    EnvConfig.apiKey(),
    rootLogger?.child({ module: 'apiKeyAuth' }),
    EnvConfig.apiKeys()
  );

  // Note: Removed disableCache middleware (no longer needed after conditional caching implementation)

  // Serves the publication from the base roots, or from its current revision. Initialized before
  // any route: a migration is finished before the first request.
  const revisions = new RevisionStore(publishedRoots, {
    enabled: EnvConfig.revisionsEnabled(),
    keep: EnvConfig.revisionsKeep(),
    logger: rootLogger,
    privateRoots: [EnvConfig.sessionsRoot()],
  });
  revisions.initialize(randomUUID);

  // Static assets with moderate caching (revalidated via ?cv= query param)
  app.use(
    '/assets',
    serveCurrentRoot(() => revisions.assetsRoot(), {
      dotfiles: 'ignore', // Never serve .staging, .revisions or any other dot entry
      etag: true,
      lastModified: true,
      maxAge: '7d', // Cache assets for 7 days; frontend appends ?cv= for cache-busting
      setHeaders: (res, filePath) => {
        // Stop MIME sniffing everywhere, and sandbox anything that is not a named inert
        // type (SVG, text, JSON, or an extension added to the allowlist later).
        applyNosniffHeader(res);
        if (!isInertAssetPath(filePath)) {
          applySandboxHeaders(res, ASSET_SANDBOX_CSP);
        }
      },
    })
  );

  // Content with conditional caching (ETag validation)
  // Enable ETags for content files but keep short max-age for freshness
  app.use(
    '/content',
    serveCurrentRoot(() => revisions.contentRoot(), {
      dotfiles: 'ignore', // Never serve .staging (raw notes, cleanup rules) or any other dot entry
      etag: true, // Enable ETag for conditional requests (If-None-Match)
      lastModified: true, // Enable Last-Modified for conditional requests (If-Modified-Since)
      maxAge: '5m', // Cache for 5 minutes, then revalidate
      cacheControl: true, // Send Cache-Control header
      setHeaders: (res, filePath) => {
        // Special handling for manifest: shorter cache + must-revalidate
        if (filePath.endsWith('_manifest.json')) {
          res.setHeader('Cache-Control', 'public, max-age=60, must-revalidate');
        }
        // Search index: always revalidate to ensure fresh results after publication
        else if (filePath.endsWith('_search-index.json') || filePath.endsWith('_backlinks.json')) {
          res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
        }
        // HTML content: moderate cache with revalidation
        else if (filePath.endsWith('.html')) {
          res.setHeader('Cache-Control', 'public, max-age=300, must-revalidate');
          // Neutralize a note opened as a top-level document: any residual XSS would
          // otherwise run with the site origin. The site fetches it, so it is unaffected.
          applySandboxHeaders(res, CONTENT_SANDBOX_CSP);
        }
      },
    })
  );

  // A missing data file answers 404 here: further down, the SSR page would answer for it.
  app.use('/content', (req, res, next) => {
    if (req.path.endsWith('.json')) return res.status(404).end();
    next();
  });

  // UI files with moderate caching (versioned via deployment)
  // Do NOT serve index.html from static - SSR middleware handles all HTML routes
  const ANGULAR_DIST = EnvConfig.uiRoot();
  app.use(
    express.static(ANGULAR_DIST, {
      index: false, // Prevent serving index.html for '/' - handled by SSR
      etag: true,
      lastModified: true,
      maxAge: '1h', // Cache UI for 1 hour
      setHeaders: (res, filePath) => {
        // Cache index.html for only 5 minutes (entry point)
        if (filePath.endsWith('index.html')) {
          res.setHeader('Cache-Control', 'public, max-age=300');
        }
      },
    })
  );

  // Log app startup and config
  rootLogger?.debug('Initializing Express app', {
    assetsRoot: publishedRoots.assetsRoot(),
    contentRoot: publishedRoots.contentRoot(),
    sessionsRoot: EnvConfig.sessionsRoot(),
    uiRoot: EnvConfig.uiRoot(),
    loggerLevel: EnvConfig.loggerLevel(),
    allowedOrigins: EnvConfig.allowedOrigins(),
    finalizationSseEnabled: EnvConfig.finalizationSseEnabled(),
  });

  const calloutRenderer = new CalloutRendererService();
  const markdownRenderer = new MarkdownItRenderer(calloutRenderer, rootLogger);
  const stagingManager = new StagingManager(
    EnvConfig.contentRoot(),
    EnvConfig.assetsRoot(),
    rootLogger,
    EnvConfig.sessionsRoot(),
    revisions
  );
  // Older versions kept session files in the served content folder: drop them (never throws)
  // Skipped when the sessions root overlaps the content root: live sessions would be deleted.
  const contentRootAbs = path.resolve(EnvConfig.contentRoot());
  const sessionsRootAbs = path.resolve(EnvConfig.sessionsRoot());
  const sessionsOverlapContent =
    sessionsRootAbs === contentRootAbs || sessionsRootAbs.startsWith(contentRootAbs + path.sep);
  if (sessionsOverlapContent) {
    rootLogger?.error('SESSIONS_ROOT must be outside CONTENT_ROOT (served publicly)', {
      contentRoot: contentRootAbs,
      sessionsRoot: sessionsRootAbs,
    });
  } else {
    void removeLegacySessionFiles(EnvConfig.contentRoot(), rootLogger);
  }
  const sessionNotesStorage = new SessionNotesFileStorage(EnvConfig.contentRoot(), rootLogger);
  const noteStorage = (sessionId: string) =>
    new NotesFileSystemStorage(stagingManager.contentStagingPath(sessionId), rootLogger);
  const manifestFileSystem = (sessionId: string) =>
    new ManifestFileSystem(stagingManager.contentStagingPath(sessionId), rootLogger);
  // Production manifest (for reading existing asset hashes in CreateSessionHandler)
  const productionManifest = new ManifestFileSystem(() => revisions.contentRoot(), rootLogger);
  const assetStorage = (sessionId: string) =>
    new AssetsFileSystemStorage(stagingManager.assetsStagingPath(sessionId), rootLogger);
  const sessionRepository = new FileSystemSessionRepository(EnvConfig.sessionsRoot(), rootLogger);
  const idGenerator = new UuidIdGenerator();
  const noteHashService = new NoteHashService();
  const uploadNotesHandler = new UploadNotesHandler(
    markdownRenderer,
    noteStorage,
    manifestFileSystem,
    rootLogger,
    sessionNotesStorage,
    undefined, // ignoredTags (set dynamically per session)
    noteHashService,
    undefined, // ignoredFrontmatterKeys
    sessionRepository
  );

  // Initialize asset scanner (Noop by default, ClamAV if enabled)
  const assetScanner = EnvConfig.virusScannerEnabled()
    ? new ClamAVAssetScanner(
        {
          host: EnvConfig.clamavHost(),
          port: EnvConfig.clamavPort(),
          timeout: EnvConfig.clamavTimeout(),
        },
        rootLogger
      )
    : new NoopAssetScanner(rootLogger);

  const assetValidator = new FileTypeAssetValidator(assetScanner, rootLogger);
  const assetHasher = new AssetHashService();
  const maxAssetSizeBytes = EnvConfig.maxAssetSizeBytes();

  // Initialize image optimizer (Sharp if enabled, Noop otherwise)
  const imageOptimizer = EnvConfig.imageOptimizationEnabled()
    ? new SharpImageOptimizer(
        {
          quality: EnvConfig.imageQuality(),
          maxWidth: EnvConfig.imageMaxWidth(),
          maxHeight: EnvConfig.imageMaxHeight(),
          convertToWebp: EnvConfig.imageConvertToWebp(),
        },
        rootLogger
      )
    : new NoopImageOptimizer();

  const uploadAssetsHandler = new UploadAssetsHandler(
    assetStorage,
    manifestFileSystem,
    assetHasher,
    assetValidator,
    maxAssetSizeBytes,
    imageOptimizer,
    rootLogger,
    productionManifest
  );
  const createSessionHandler = new CreateSessionHandler(
    idGenerator,
    sessionRepository,
    productionManifest,
    rootLogger,
    imageOptimizer
  );
  const finishSessionHandler = new FinishSessionHandler(sessionRepository, rootLogger, idGenerator);
  const abortSessionHandler = new AbortSessionHandler(sessionRepository, rootLogger);
  const sessionFinalizer = new SessionFinalizerService(
    sessionNotesStorage,
    stagingManager,
    markdownRenderer,
    noteStorage,
    manifestFileSystem,
    sessionRepository,
    rootLogger
  );

  const finalizationJobService = new SessionFinalizationJobService(
    sessionFinalizer,
    stagingManager,
    sessionRepository,
    rootLogger,
    EnvConfig.maxConcurrentFinalizationJobs(),
    {
      historyMaxBytes: EnvConfig.finalizationHistoryMaxBytes(),
      maxDeleteRatio: EnvConfig.publishMaxDeleteRatio(),
      revisions,
      backlinksMaxPerPage: EnvConfig.backlinksMaxPerPage(),
    }
  );
  // Single-use tickets open the stream; the signed token in the query only under
  // ADMIN_LEGACY_STREAM_TOKEN, for plugins older than the ticket. Without API_KEY (only
  // API_KEYS, which holds hashes), that token is signed with a per-process secret: a token
  // issued before a restart is then refused.
  const finalizationStreamAuth: FinalizationStreamAuth = {
    tickets: new FinalizationStreamTicketService(),
    legacyTokens: EnvConfig.adminLegacyStreamTokenEnabled()
      ? new FinalizationStreamTokenService(
          `${EnvConfig.apiKey() || randomBytes(32).toString('hex')}:finalization-sse`
        )
      : undefined,
  };
  backpressure.authorizeFinalizationStreams(
    createFinalizationStreamAuthorizer(finalizationStreamAuth)
  );

  // Content version service for PWA cache invalidation
  const contentVersionService = new ContentVersionService(
    () => revisions.contentRoot(),
    rootLogger
  );
  const runtimeControl = new AdminRuntimeControlService();
  const adminDashboardService = new AdminDashboardService(
    productionManifest,
    contentVersionService,
    sessionRepository,
    finalizationJobService,
    runtimeControl,
    backpressure,
    perfMonitor,
    rootLogger,
    EnvConfig,
    revisions
  );

  // Hook finalization completion to update content version
  finalizationJobService.onJobCompleted(async () => {
    await contentVersionService.updateVersion();
  });

  // A restart must not lose a finalization that was queued or running: take it up again.
  void finalizationJobService.resumeInterruptedFinalizations();

  // Cleanup old jobs every 10 minutes without keeping the process alive just for housekeeping.
  const cleanupIntervalId = setInterval(
    () => {
      finalizationJobService.cleanupOldJobs(3600000); // 1 hour
    },
    10 * 60 * 1000
  );
  if (cleanupIntervalId.unref) {
    cleanupIntervalId.unref();
  }

  // One lock per session, shared by the session routes and the abandoned sessions purge.
  const sessionLocks = new KeyedMutex({
    warnAfterMs: EnvConfig.sessionLockWaitWarnSeconds() * 1000,
    logger: rootLogger?.child({ module: 'sessionLocks' }),
  });
  // Purges sessions left pending or active; its timer does not keep the process alive.
  new SessionRetentionService({
    sessionRepository,
    abortSessionHandler,
    stagingManager,
    removeIntent: (sessionId) => revisions.removeIntent(sessionId),
    locks: sessionLocks,
    logger: rootLogger,
    abandonAfterHours: EnvConfig.sessionAbandonAfterHours(),
    retentionDays: EnvConfig.sessionRetentionDays(),
    intervalMinutes: EnvConfig.sessionPurgeIntervalMinutes(),
  }).start();

  // API routes (protégées par API key)
  const apiRouter = express.Router();
  apiRouter.use(apiKeyMiddleware);

  // Chunked upload middleware (must be before session controller)
  const chunkedUploadMiddleware = new ChunkedUploadMiddleware(rootLogger);
  apiRouter.use(chunkedUploadMiddleware.handle());

  apiRouter.use(createPingController(rootLogger));
  apiRouter.use(createMaintenanceModeMiddleware(runtimeControl, rootLogger));

  apiRouter.use(
    createMaintenanceController(stagingManager, rootLogger, revisions, async () => {
      await contentVersionService.updateVersion();
      ssrService.clearCache();
    })
  );

  apiRouter.use(
    createSessionController({
      createSessionHandler,
      finishSessionHandler,
      abortSessionHandler,
      notePublicationHandler: uploadNotesHandler,
      assetPublicationHandler: uploadAssetsHandler,
      stagingManager,
      calloutRenderer,
      finalizationJobService,
      finalizationStreamAuth,
      sessionRepository,
      finalizationRealtimeEnabled: EnvConfig.finalizationSseEnabled(),
      logger: rootLogger,
      sessionLocks,
      uploadAcknowledgements: sessionRepository,
      sessionNotesStorage,
    })
  );

  // Log incoming requests (before routes for accurate timing)
  app.use((req, res, next) => {
    const startTime = Date.now();
    res.on('finish', () => {
      const duration = Date.now() - startTime;
      rootLogger?.debug('Request completed', {
        method: req.method,
        url: sanitizeLogUrl(req.originalUrl),
        status: res.statusCode,
        duration: `${duration}ms`,
        ip: req.ip,
      });
    });
    next();
  });

  app.use('/api', apiRouter);

  if (EnvConfig.adminDashboardEnabled()) {
    const adminCredentials = {
      usernameHash: EnvConfig.adminUsernameHash(),
      passwordHash: EnvConfig.adminPasswordHash(),
    };
    // The signing key mixes a server secret with the credential hashes: rotating the admin
    // password invalidates every issued token, and the hashes alone cannot forge one.
    const adminSessionTokenService = new AdminSessionTokenService(
      deriveAdminSessionKey(
        { configuredSecret: EnvConfig.adminSessionSecret(), ...adminCredentials },
        rootLogger
      ),
      undefined,
      undefined,
      EnvConfig.adminRevokedTokensFile(),
      rootLogger?.child({ module: 'adminSession' })
    );

    // Session en cookie HttpOnly ; le bearer n'est accepté que si les scripts sont autorisés.
    const adminTransport = { bearerScriptsEnabled: EnvConfig.adminBearerScriptsEnabled() };
    const adminRouter = express.Router();
    // Cookie-authenticated responses must never be kept by a shared cache.
    adminRouter.use((_req, res, next) => {
      res.setHeader('Cache-Control', 'no-store');
      next();
    });
    // Unauthenticated login endpoint that exchanges credentials for a token.
    adminRouter.use(
      createAdminAuthController(
        { ...adminCredentials, ...adminTransport, secureCookie: EnvConfig.adminSecureCookie() },
        adminSessionTokenService,
        rootLogger
      )
    );
    // Every other admin route requires a valid session token.
    adminRouter.use(
      createAdminTokenAuthMiddleware(adminSessionTokenService, rootLogger, adminTransport)
    );
    adminRouter.use(
      createAdminRevisionsController(
        revisions,
        async () => {
          await contentVersionService.updateVersion();
          ssrService.clearCache();
        },
        () => {
          // `pending` covers a job taken from the queue and not yet marked as processing.
          const { pending, processing } = finalizationJobService.getQueueStats();
          return pending + processing > 0;
        },
        rootLogger
      )
    );
    adminRouter.use(createAdminDashboardController(adminDashboardService, rootLogger, revisions));
    app.use(EnvConfig.adminApiPath(), adminRouter);
  }

  // Content version endpoints (public, no API key required)
  // These must be before static file handlers to ensure they're handled by Express
  const contentVersionRouter = createContentVersionController(contentVersionService, rootLogger);
  app.use(contentVersionRouter);
  app.use(
    createFinalizationEventsController(finalizationJobService, finalizationStreamAuth, rootLogger)
  );

  // SEO routes (sitemap.xml, robots.txt)
  const manifestLoader = async (): Promise<Manifest> => {
    const fs = await import('node:fs/promises');
    const manifestPath = path.join(revisions.contentRoot(), '_manifest.json');
    const raw = await fs.readFile(manifestPath, 'utf-8');
    return readVersioned(JSON.parse(raw), MANIFEST_MIGRATIONS) as Manifest;
  };

  const seoRouter = createSeoController(manifestLoader, EnvConfig.baseUrl(), rootLogger);
  app.use('/seo', seoRouter);

  // Redirect middleware (301 redirects from canonicalMap)
  // Must be BEFORE Angular routing to intercept old routes
  app.use(createRedirectMiddleware(manifestLoader, rootLogger));

  app.use(
    createHealthCheckController(
      {
        backpressure,
        perfMonitor,
      },
      rootLogger
    )
  );

  app.get('/public-config', (req, res) => {
    void (async (): Promise<void> => {
      rootLogger?.debug('Serving public config');
      let locale: 'en' | 'fr' = 'fr';
      try {
        const manifest = await manifestLoader();
        locale = manifest.locale ?? 'fr';
      } catch {
        rootLogger?.debug('Could not load manifest for locale, using default');
      }
      res.json({
        baseUrl: EnvConfig.baseUrl(),
        siteName: EnvConfig.siteName(),
        author: EnvConfig.author(),
        repoUrl: EnvConfig.repoUrl(),
        reportIssuesUrl: EnvConfig.reportIssuesUrl(),
        homeWelcomeTitle: EnvConfig.homeWelcomeTitle(),
        locale,
        adminApiPath: EnvConfig.adminDashboardEnabled() ? EnvConfig.adminApiPath() : '',
        adminDashboardEnabled: EnvConfig.adminDashboardEnabled(),
      });
    })();
  });

  // PWA: Dynamic Web App Manifest with SITE_NAME and locale from config
  app.get('/manifest.webmanifest', (req, res) => {
    void (async (): Promise<void> => {
      const siteName = EnvConfig.siteName();
      const shortName = siteName.length > 12 ? siteName.slice(0, 12) : siteName;

      let locale: 'en' | 'fr' = 'fr';
      try {
        const manifest = await manifestLoader();
        locale = manifest.locale ?? 'fr';
      } catch {
        rootLogger?.debug('Could not load manifest for locale, using default');
      }

      // i18n for PWA texts
      const i18n = {
        en: {
          description: `Browse published content from ${siteName}`,
          shortcuts: { home: 'Home', search: 'Search' },
        },
        fr: {
          description: `Explorez le contenu publié de ${siteName}`,
          shortcuts: { home: 'Accueil', search: 'Recherche' },
        },
      };
      const texts = i18n[locale];

      rootLogger?.debug('Serving dynamic manifest.webmanifest', { locale });
      res.setHeader('Content-Type', 'application/manifest+json');
      res.json({
        name: siteName,
        short_name: shortName,
        description: texts.description,
        lang: locale,
        dir: 'ltr',
        theme_color: '#1a1e24',
        background_color: '#1a1e24',
        display: 'standalone',
        orientation: 'any',
        scope: '/',
        start_url: '/',
        id: '/',
        categories: ['books', 'education', 'productivity'],
        icons: [
          { src: 'assets/icons/icon-72x72.png', sizes: '72x72', type: 'image/png', purpose: 'any' },
          { src: 'assets/icons/icon-96x96.png', sizes: '96x96', type: 'image/png', purpose: 'any' },
          {
            src: 'assets/icons/icon-128x128.png',
            sizes: '128x128',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: 'assets/icons/icon-144x144.png',
            sizes: '144x144',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: 'assets/icons/icon-152x152.png',
            sizes: '152x152',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: 'assets/icons/icon-192x192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: 'assets/icons/icon-384x384.png',
            sizes: '384x384',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: 'assets/icons/icon-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: 'assets/icons/icon-192x192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'maskable',
          },
          {
            src: 'assets/icons/icon-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
        shortcuts: [
          {
            name: texts.shortcuts.home,
            short_name: texts.shortcuts.home,
            url: '/',
            icons: [{ src: 'assets/icons/icon-96x96.png', sizes: '96x96', type: 'image/png' }],
          },
          {
            name: texts.shortcuts.search,
            short_name: texts.shortcuts.search,
            url: '/search',
            icons: [{ src: 'assets/icons/icon-96x96.png', sizes: '96x96', type: 'image/png' }],
          },
        ],
      });
    })();
  });

  // SEO redirects: /robots.txt and /sitemap.xml to /seo/ endpoints
  app.get('/robots.txt', (req, res) => res.redirect(301, '/seo/robots.txt'));
  app.get('/sitemap.xml', (req, res) => res.redirect(301, '/seo/sitemap.xml'));

  // Angular SSR for all other routes
  // Initialize SSR service (lazy loading on first request)
  const ssrEnabled = EnvConfig.ssrEnabled();
  const trustedOrigin = EnvConfig.baseUrlOrNull(rootLogger);
  if (ssrEnabled && !trustedOrigin) {
    rootLogger?.warn(
      'SSR is enabled without a valid BASE_URL: the render origin comes from the Host header, so a forged Host can poison absolute URLs and the SSR cache'
    );
  }
  const ssrService = createAngularSSRService(
    EnvConfig.uiServerRoot(),
    ANGULAR_DIST,
    ssrEnabled,
    rootLogger,
    () => revisions.contentRoot(), // For cache invalidation based on manifest changes
    true, // Enable SSR caching
    trustedOrigin // Avoids Host-header cache poisoning
  );

  const staticIndexPath = resolveStaticBrowserEntryPath(ANGULAR_DIST);

  app.get('*', (req, res, next) => {
    ssrService.middleware(staticIndexPath)(req, res, next).catch(next);
  });

  // Log app ready
  rootLogger?.debug('Express app initialized');

  return { app, logger: rootLogger, perfMonitor };
}

function resolveStaticBrowserEntryPath(browserDistPath: string): string {
  const preferredCsrEntry = path.join(browserDistPath, 'index.csr.html');
  if (fs.existsSync(preferredCsrEntry)) {
    return preferredCsrEntry;
  }

  return path.join(browserDistPath, 'index.html');
}
