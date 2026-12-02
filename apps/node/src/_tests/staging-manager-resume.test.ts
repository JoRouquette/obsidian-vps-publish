import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { StagingManager } from '../infra/filesystem/staging-manager';

describe('StagingManager - promotion that can be replayed', () => {
  let tmp: string;
  let contentRoot: string;
  let assetsRoot: string;
  let staging: StagingManager;

  const exists = async (target: string) =>
    fs
      .access(target)
      .then(() => true)
      .catch(() => false);

  const writeStagingManifest = async (sessionId: string) => {
    const dir = staging.contentStagingPath(sessionId);
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(
      path.join(dir, '_manifest.json'),
      JSON.stringify({
        sessionId,
        createdAt: '2026-12-02T10:00:00.000Z',
        lastUpdatedAt: '2026-12-02T10:00:00.000Z',
        pages: [],
      }),
      'utf8'
    );
  };

  const writeStagingAsset = async (sessionId: string, name: string) => {
    const dir = staging.assetsStagingPath(sessionId);
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, name), 'png-bytes', 'utf8');
  };

  beforeEach(async () => {
    tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'staging-resume-'));
    contentRoot = path.join(tmp, 'content');
    assetsRoot = path.join(tmp, 'assets');
    await fs.mkdir(contentRoot, { recursive: true });
    await fs.mkdir(assetsRoot, { recursive: true });
    staging = new StagingManager(contentRoot, assetsRoot);
  });

  afterEach(async () => {
    await fs.rm(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });

  it('removes the staging after the promotion by default', async () => {
    await writeStagingManifest('s1');
    await writeStagingAsset('s1', 'a.png');

    await staging.promoteSession('s1', []);

    expect(await exists(staging.contentStagingPath('s1'))).toBe(false);
    expect(await exists(staging.assetsStagingPath('s1'))).toBe(false);
    expect(await exists(path.join(assetsRoot, 'a.png'))).toBe(true);
  });

  it('keeps the staging when asked to, until it is released', async () => {
    await writeStagingManifest('s1');
    await writeStagingAsset('s1', 'a.png');

    await staging.promoteSession('s1', [], undefined, undefined, 'rev-1', { keepStaging: true });

    expect(await exists(staging.contentStagingPath('s1'))).toBe(true);
    expect(await exists(path.join(staging.assetsStagingPath('s1'), 'a.png'))).toBe(true);

    await staging.releaseStaging('s1');

    expect(await exists(staging.contentStagingPath('s1'))).toBe(false);
    expect(await exists(staging.assetsStagingPath('s1'))).toBe(false);
  });

  it('keeps the published assets when the promotion is replayed after an interruption', async () => {
    await writeStagingManifest('s1');
    await writeStagingAsset('s1', 'a.png');
    await staging.promoteSession('s1', [], undefined, undefined, 'rev-1', { keepStaging: true });

    // The finalization starts over: the rebuild wipes the content staging, the manifest included.
    await fs.rm(staging.contentStagingPath('s1'), { recursive: true, force: true });
    await writeStagingManifest('s1');
    await staging.promoteSession('s1', [], undefined, undefined, 'rev-1', { keepStaging: true });

    expect(await exists(path.join(assetsRoot, 'a.png'))).toBe(true);
  });

  it('characterization: a replay without the assets staging drops the published assets (why keepStaging exists)', async () => {
    await writeStagingManifest('s1');
    await writeStagingAsset('s1', 'a.png');
    await staging.promoteSession('s1', [], undefined, undefined, 'rev-1');

    await writeStagingManifest('s1');
    await staging.promoteSession('s1', [], undefined, undefined, 'rev-1');

    // Documents why the finalization job must keep the staging until the job is completed.
    expect(await exists(path.join(assetsRoot, 'a.png'))).toBe(false);
  });
});
