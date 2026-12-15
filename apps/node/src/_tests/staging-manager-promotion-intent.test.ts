import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { StaleBaseRevisionError } from '@core-domain';

import { StagingManager } from '../infra/filesystem/staging-manager';

/**
 * Order of the promotion: intent, staging copy, manifest, removed pages, assets, end of intent.
 * An interruption leaves a consistent superset that a replay of the same session completes.
 */
describe('StagingManager - promotion intent and order', () => {
  const SESSION = 's1';
  const ROUTES = ['/keep', '/new'];
  let tmp: string;
  let contentRoot: string;
  let assetsRoot: string;
  let staging: StagingManager;

  const exists = (target: string) =>
    fs
      .access(target)
      .then(() => true)
      .catch(() => false);

  const page = (route: string) => ({
    id: route,
    title: route,
    slug: route.slice(1),
    route,
    publishedAt: '2026-12-01T10:00:00.000Z',
  });

  const readManifest = async () =>
    JSON.parse(await fs.readFile(path.join(contentRoot, '_manifest.json'), 'utf8')) as {
      sessionId: string;
      schemaVersion?: number;
      contentRevision?: string;
      pages: Array<{ route: string }>;
    };

  const intentPath = () => path.join(contentRoot, '.promotion-intent.json');

  /** Fails the rename that replaces the production manifest, before or after it happens. */
  const crashOnManifestRename = (after: boolean) => {
    const realRename = fs.rename.bind(fs);
    jest.spyOn(fs, 'rename').mockImplementation(async (from, to) => {
      if (String(to) === path.join(contentRoot, '_manifest.json')) {
        if (after) await realRename(from, to);
        throw new Error('process killed');
      }
      return realRename(from, to);
    });
  };

  const promote = () =>
    staging.promoteSession(SESSION, ROUTES, undefined, undefined, 'rev-1', { keepStaging: true });

  beforeEach(async () => {
    tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'promotion-intent-'));
    contentRoot = path.join(tmp, 'content');
    assetsRoot = path.join(tmp, 'assets');
    staging = new StagingManager(contentRoot, assetsRoot);

    // Production: /keep stays in the vault, /gone was removed from it.
    await fs.mkdir(contentRoot, { recursive: true });
    await fs.mkdir(assetsRoot, { recursive: true });
    await fs.writeFile(
      path.join(contentRoot, '_manifest.json'),
      JSON.stringify({
        sessionId: 'old',
        createdAt: '2026-12-01T10:00:00.000Z',
        lastUpdatedAt: '2026-12-01T10:00:00.000Z',
        contentRevision: 'rev-0',
        pages: [page('/keep'), page('/gone')],
      })
    );
    await fs.writeFile(path.join(contentRoot, 'keep.html'), 'keep');
    await fs.writeFile(path.join(contentRoot, 'gone.html'), 'gone');

    // Staging: the session publishes /new with one asset.
    const stagingContent = staging.contentStagingPath(SESSION);
    const stagingAssets = staging.assetsStagingPath(SESSION);
    await fs.mkdir(stagingContent, { recursive: true });
    await fs.mkdir(stagingAssets, { recursive: true });
    await fs.writeFile(
      path.join(stagingContent, '_manifest.json'),
      JSON.stringify({
        sessionId: SESSION,
        createdAt: '2026-12-02T10:00:00.000Z',
        lastUpdatedAt: '2026-12-02T10:00:00.000Z',
        pages: [page('/new')],
        assets: [
          {
            path: 'new.png',
            hash: 'h',
            size: 3,
            mimeType: 'image/png',
            uploadedAt: '2026-12-02T10:00:00.000Z',
          },
        ],
      })
    );
    await fs.writeFile(path.join(stagingContent, 'new.html'), 'new');
    await fs.writeFile(path.join(stagingAssets, 'new.png'), 'png');
  });

  afterEach(async () => {
    jest.restoreAllMocks();
    await fs.rm(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });

  it('keeps the previous manifest and all its pages when stopped before the manifest', async () => {
    crashOnManifestRename(false);

    await expect(promote()).rejects.toThrow('process killed');

    const manifest = await readManifest();
    expect(manifest.sessionId).toBe('old');
    expect(manifest.pages.map((p) => p.route).sort()).toEqual(['/gone', '/keep']);
    expect(await exists(path.join(contentRoot, 'keep.html'))).toBe(true);
    expect(await exists(path.join(contentRoot, 'gone.html'))).toBe(true);
    // The intent of this session stays, with the revision the replay must reuse.
    expect(await staging.readPromotionIntent(SESSION)).toMatchObject({
      sessionId: SESSION,
      targetRevision: 'rev-1',
    });
    expect(await staging.readPromotionIntent('another-session')).toBeNull();
  });

  it('completes the promotion when replayed after a stop that followed the manifest', async () => {
    crashOnManifestRename(true);
    await expect(promote()).rejects.toThrow('process killed');
    expect((await readManifest()).sessionId).toBe(SESSION);
    expect(await exists(path.join(contentRoot, 'gone.html'))).toBe(true);
    jest.restoreAllMocks();

    await promote();

    const manifest = await readManifest();
    expect(manifest.pages.map((p) => p.route).sort()).toEqual(['/keep', '/new']);
    expect(manifest.contentRevision).toBe('rev-1');
    // The new manifest no longer lists /gone: the intent carries its removal to the replay.
    expect(await exists(path.join(contentRoot, 'gone.html'))).toBe(false);
    expect(await exists(path.join(contentRoot, 'keep.html'))).toBe(true);
    expect(await exists(path.join(contentRoot, 'new.html'))).toBe(true);
    expect(await exists(path.join(assetsRoot, 'new.png'))).toBe(true);
    await staging.releaseStaging(SESSION);
    expect(await exists(intentPath())).toBe(false);
  });

  it('writes the production manifest atomically, versioned, and frees the intent on release', async () => {
    const rename = jest.spyOn(fs, 'rename');

    await promote();

    expect(rename).toHaveBeenCalledWith(
      expect.stringMatching(/\.tmp$/),
      path.join(contentRoot, '_manifest.json')
    );
    const manifest = await readManifest();
    expect(manifest.schemaVersion).toBe(1);
    expect(manifest.contentRevision).toBe('rev-1');
    const leftovers = (await fs.readdir(contentRoot)).filter((name) => name.endsWith('.tmp'));
    expect(leftovers).toEqual([]);
    // Kept until the caller records the end of the job: a restart in between replays it.
    expect(await exists(intentPath())).toBe(true);
    await staging.releaseStaging(SESSION);
    expect(await exists(intentPath())).toBe(false);
    expect(await exists(path.join(contentRoot, 'gone.html'))).toBe(false);
  });

  describe('base revision check', () => {
    const promoteOn = (sessionId: string, baseRevision: string | undefined, target: string) =>
      staging.promoteSession(sessionId, ROUTES, undefined, undefined, target, {
        keepStaging: true,
        baseRevision,
      });

    it('refuses the second of two sessions opened on the same revision, writing nothing', async () => {
      // Second session, opened on rev-0 too, publishes /other.
      const otherStaging = staging.contentStagingPath('s2');
      await fs.mkdir(otherStaging, { recursive: true });
      await fs.mkdir(staging.assetsStagingPath('s2'), { recursive: true });
      await fs.writeFile(
        path.join(otherStaging, '_manifest.json'),
        JSON.stringify({
          sessionId: 's2',
          createdAt: '2026-12-02T10:00:00.000Z',
          lastUpdatedAt: '2026-12-02T10:00:00.000Z',
          pages: [page('/other')],
        })
      );
      await fs.writeFile(path.join(otherStaging, 'other.html'), 'other');

      await promoteOn(SESSION, 'rev-0', 'rev-1');
      const before = await fs.readFile(path.join(contentRoot, '_manifest.json'), 'utf8');

      const refused = staging.promoteSession(
        's2',
        ['/keep', '/other'],
        undefined,
        undefined,
        'rev-2',
        {
          keepStaging: true,
          baseRevision: 'rev-0',
        }
      );
      await expect(refused).rejects.toBeInstanceOf(StaleBaseRevisionError);
      await expect(refused).rejects.toThrow(/publish again/);

      expect(await fs.readFile(path.join(contentRoot, '_manifest.json'), 'utf8')).toBe(before);
      expect(await exists(path.join(contentRoot, 'other.html'))).toBe(false);
      expect(await exists(path.join(contentRoot, 'new.html'))).toBe(true);
    });

    it('accepts the replay of the session after a stop that followed the manifest', async () => {
      crashOnManifestRename(true);
      await expect(promoteOn(SESSION, 'rev-0', 'rev-1')).rejects.toThrow('process killed');
      jest.restoreAllMocks();
      expect(await staging.readPromotionIntent(SESSION)).toMatchObject({
        baseRevision: 'rev-0',
        targetRevision: 'rev-1',
      });

      // Production is now rev-1, the base is still rev-0: the intent of this session covers it.
      await promoteOn(SESSION, 'rev-0', 'rev-1');

      expect((await readManifest()).contentRevision).toBe('rev-1');
      await staging.releaseStaging(SESSION);
      expect(await exists(intentPath())).toBe(false);
    });

    it('replays idempotently a complete promotion whose end was not recorded', async () => {
      await promoteOn(SESSION, 'rev-0', 'rev-1');
      // Restart before `completed`: staging and intent are still there, production is rev-1.
      await promoteOn(SESSION, 'rev-0', 'rev-1');

      expect((await readManifest()).contentRevision).toBe('rev-1');
      await staging.releaseStaging(SESSION);
      expect(await exists(intentPath())).toBe(false);
    });

    it('does not remove the intent of another session on release', async () => {
      await promoteOn(SESSION, 'rev-0', 'rev-1');

      await staging.releaseStaging('s2');

      expect(await exists(intentPath())).toBe(true);
    });

    it('does not check a session without base revision', async () => {
      await promoteOn(SESSION, undefined, 'rev-1');

      expect((await readManifest()).contentRevision).toBe('rev-1');
    });
  });
});
