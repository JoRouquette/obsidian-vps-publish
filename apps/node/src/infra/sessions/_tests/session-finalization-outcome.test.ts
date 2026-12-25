import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { type LoggerPort, type ManifestPage, type Session, Slug } from '@core-domain';

import { ManifestFileSystem } from '../../filesystem/manifest-file-system';
import type { StagingManager } from '../../filesystem/staging-manager';
import { SessionFinalizationJobService } from '../session-finalization-job.service';
import type { SessionFinalizerService } from '../session-finalizer.service';

/**
 * A finalization ends in one of three outcomes: success, success with warnings (`result.warnings`),
 * or failure. The production files are real files in a temporary content root; the promotion and
 * the index rebuilds are stubbed, so each test writes the production state it checks.
 */
describe('SessionFinalizationJobService - finalization outcome', () => {
  const REVISION = 'rev-1';
  let contentRoot: string;
  let stored: Map<string, Session>;
  let service: SessionFinalizationJobService;

  const session = (extra: Partial<Session> = {}): Session => ({
    id: 's1',
    notesPlanned: 1,
    assetsPlanned: 0,
    notesProcessed: 1,
    assetsProcessed: 0,
    status: 'finished',
    createdAt: new Date('2026-12-01T10:00:00Z'),
    updatedAt: new Date('2026-12-01T10:00:00Z'),
    vaultPaths: [],
    ...extra,
  });

  const page = (route: string): ManifestPage => ({
    id: route,
    title: route,
    slug: Slug.fromRoute(route),
    route,
    publishedAt: new Date('2026-12-01T10:00:00Z'),
  });

  /** Production as a correct promotion leaves it: manifest, HTML of each page, search index. */
  const givenProduction = async (
    routes: string[],
    options: { htmlFor?: string[]; indexRoutes?: string[]; indexRevision?: string } = {}
  ) => {
    await new ManifestFileSystem(contentRoot).save({
      sessionId: 's1',
      createdAt: new Date('2026-12-01T10:00:00Z'),
      lastUpdatedAt: new Date('2026-12-01T10:00:00Z'),
      contentRevision: REVISION,
      pages: routes.map(page),
    });
    for (const route of options.htmlFor ?? routes) {
      const file = path.join(contentRoot, `${route}.html`);
      await fs.mkdir(path.dirname(file), { recursive: true });
      await fs.writeFile(file, '<html></html>', 'utf8');
    }
    await fs.writeFile(
      path.join(contentRoot, '_search-index.json'),
      JSON.stringify({
        contentRevision: options.indexRevision ?? REVISION,
        builtAt: '2026-12-01T10:00:00Z',
        entries: (options.indexRoutes ?? routes).map((route) => ({
          route,
          title: route,
          sentences: [],
        })),
      }),
      'utf8'
    );
  };

  const finalize = async () => {
    const jobId = await service.queueFinalization('s1');
    try {
      await service.waitForJob(jobId, 5000);
    } catch {
      // The outcome is read from the job below.
    }
    return service.getJobStatus(jobId)!;
  };

  beforeEach(async () => {
    contentRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'finalization-outcome-'));
    stored = new Map([['s1', session()]]);
    const repository = {
      findById: jest.fn(async (id: string) => stored.get(id) ?? null),
      save: jest.fn(async (saved: Session) => {
        stored.set(saved.id, structuredClone(saved));
      }),
      listFinalizing: jest.fn(async () => []),
      listFinishedWithoutFinalization: jest.fn(async () => []),
    };
    const finalizer = {
      rebuildFromStored: jest.fn().mockResolvedValue(undefined),
      clearStoredNotes: jest.fn().mockResolvedValue(undefined),
    } as unknown as SessionFinalizerService;
    const staging = {
      promoteSession: jest.fn().mockResolvedValue(undefined),
      releaseStaging: jest.fn().mockResolvedValue(undefined),
      readPromotionIntent: jest.fn().mockResolvedValue({ targetRevision: REVISION }),
      contentRootPath: contentRoot,
      get publishedContentRoot() {
        return (this as unknown as { contentRootPath: string }).contentRootPath;
      },
      contentStagingPath: jest.fn((id: string) => path.join(contentRoot, '.staging', id)),
    } as unknown as StagingManager;
    const logger = {
      child: jest.fn().mockReturnThis(),
      debug: jest.fn(),
      info: jest.fn(),
      warn: jest.fn(),
      error: jest.fn(),
    } as unknown as LoggerPort;
    for (const name of ['rebuildProductionHtmlIndexes', 'rebuildProductionSearchIndex']) {
      jest.spyOn(SessionFinalizationJobService.prototype as any, name).mockResolvedValue(undefined);
    }
    service = new SessionFinalizationJobService(finalizer, staging, repository as any, logger, 1);
  });

  afterEach(async () => {
    jest.restoreAllMocks();
    await fs.rm(contentRoot, { recursive: true, force: true });
  });

  it('succeeds without warnings when production matches the publication', async () => {
    await givenProduction(['/a', '/notes/b']);

    const job = await finalize();

    expect(job.status).toBe('completed');
    expect(job.result?.warnings).toBeUndefined();
  });

  it('records the API client id of the session in the job and its history line', async () => {
    stored.set('s1', session({ apiClientId: 'laptop' }));
    await givenProduction(['/a']);

    const job = await finalize();
    await (service as unknown as { historyWrites: Promise<void> }).historyWrites;

    expect(job.apiClientId).toBe('laptop');
    const [entry] = await service.getPersistedHistory(1);
    expect(entry.apiClientId).toBe('laptop');
  });

  it('turns a failing completion callback into a warning, the publication staying a success', async () => {
    await givenProduction(['/a']);
    service.onJobCompleted(async () => {
      throw new Error('cache invalidation down');
    });

    const job = await finalize();

    expect(job.status).toBe('completed');
    expect(job.result?.warnings).toEqual([expect.stringContaining('cache invalidation down')]);
    expect(stored.get('s1')?.finalization?.result?.warnings).toEqual(job.result?.warnings);
  });

  it('warns when fewer notes or assets arrived than planned', async () => {
    stored.set('s1', session({ notesPlanned: 3, notesProcessed: 2 }));
    await givenProduction(['/a']);

    const job = await finalize();

    expect(job.status).toBe('completed');
    expect(job.result?.warnings).toEqual([expect.stringContaining('2/3 notes')]);
  });

  it('fails when a route of the production manifest has no HTML on disk', async () => {
    await givenProduction(['/a', '/notes/b'], { htmlFor: ['/a'] });

    const job = await finalize();

    expect(job.status).toBe('failed');
    expect(job.error).toContain('/notes/b');
    expect(stored.get('s1')?.finalization?.state).toBe('failed');
  });

  it('warns when the search index misses a route of the manifest', async () => {
    await givenProduction(['/a', '/b'], { indexRoutes: ['/a'] });

    const job = await finalize();

    expect(job.status).toBe('completed');
    expect(job.result?.warnings).toEqual([expect.stringContaining('/b')]);
  });

  it('warns when the search index was built for another revision', async () => {
    await givenProduction(['/a'], { indexRevision: 'rev-0' });

    const job = await finalize();

    expect(job.status).toBe('completed');
    expect(job.result?.warnings).toEqual([expect.stringContaining('rev-0')]);
  });

  it('warns when the production manifest carries another revision than the publication', async () => {
    await givenProduction(['/a']);
    const manifestPath = path.join(contentRoot, '_manifest.json');
    const raw = JSON.parse(await fs.readFile(manifestPath, 'utf8'));
    await fs.writeFile(manifestPath, JSON.stringify({ ...raw, contentRevision: 'rev-9' }), 'utf8');

    const job = await finalize();

    expect(job.status).toBe('completed');
    expect(job.result?.warnings).toEqual(
      expect.arrayContaining([expect.stringContaining('rev-9')])
    );
  });

  it('warns when the content version left by the callbacks is not the published revision', async () => {
    await givenProduction(['/a']);
    // A version update that failed silently leaves the previous version file in place.
    service.onJobCompleted(async () => {
      await fs.writeFile(
        path.join(contentRoot, '_content-version.json'),
        JSON.stringify({ version: 'x', contentRevision: 'rev-0', generatedAt: '' }),
        'utf8'
      );
    });

    const job = await finalize();

    expect(job.status).toBe('completed');
    expect(job.result?.warnings).toEqual([expect.stringContaining('content version')]);
  });

  it('accepts a content version that matches the published revision', async () => {
    await givenProduction(['/a']);
    service.onJobCompleted(async () => {
      await fs.writeFile(
        path.join(contentRoot, '_content-version.json'),
        JSON.stringify({ version: 'x', contentRevision: REVISION, generatedAt: '' }),
        'utf8'
      );
    });

    const job = await finalize();

    expect(job.result?.warnings).toBeUndefined();
  });
});
