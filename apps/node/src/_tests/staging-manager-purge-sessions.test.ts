import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { StagingManager } from '../infra/filesystem/staging-manager';

describe('StagingManager.purgeAll with a sessions root', () => {
  let base: string;

  beforeEach(() => {
    base = fs.mkdtempSync(path.join(os.tmpdir(), 'purge-sessions-'));
    for (const dir of ['content', 'assets', 'sessions']) {
      fs.mkdirSync(path.join(base, dir));
      fs.writeFileSync(path.join(base, dir, 'file.json'), '{}');
    }
  });

  afterEach(() => {
    fs.rmSync(base, { recursive: true, force: true });
  });

  it('also empties the sessions root', async () => {
    const manager = new StagingManager(
      path.join(base, 'content'),
      path.join(base, 'assets'),
      undefined,
      path.join(base, 'sessions')
    );

    await manager.purgeAll();

    expect(fs.readdirSync(path.join(base, 'content'))).toEqual([]);
    expect(fs.readdirSync(path.join(base, 'assets'))).toEqual([]);
    expect(fs.readdirSync(path.join(base, 'sessions'))).toEqual([]);
  });

  it('keeps the reserved revisions folder of both published roots', async () => {
    for (const dir of ['content', 'assets']) {
      fs.mkdirSync(path.join(base, dir, '.revisions', 'r1'), { recursive: true });
      fs.writeFileSync(path.join(base, dir, '.revisions', 'r1', 'kept.txt'), 'kept');
    }
    const manager = new StagingManager(path.join(base, 'content'), path.join(base, 'assets'));

    await manager.purgeAll();

    expect(fs.readdirSync(path.join(base, 'content'))).toEqual(['.revisions']);
    expect(fs.readdirSync(path.join(base, 'assets'))).toEqual(['.revisions']);
  });

  it('keeps the revisions assets while synchronizing the published assets', async () => {
    const assets = path.join(base, 'assets');
    const revisionAsset = path.join(assets, '.revisions', 'r1', 'kept.txt');
    const stagingAssets = path.join(base, 'staging-assets');
    fs.mkdirSync(path.dirname(revisionAsset), { recursive: true });
    fs.writeFileSync(revisionAsset, 'kept');
    fs.mkdirSync(stagingAssets);
    const nested = path.join(assets, 'folder', '.revisions', 'obsolete.txt');
    fs.mkdirSync(path.dirname(nested), { recursive: true });
    fs.writeFileSync(nested, 'obsolete');
    const manager = new StagingManager(path.join(base, 'content'), assets);

    await (
      manager as unknown as {
        synchronizeAssets(staging: string, referenced: Set<string>): Promise<void>;
      }
    ).synchronizeAssets(stagingAssets, new Set());

    expect(fs.existsSync(revisionAsset)).toBe(true);
    expect(fs.existsSync(path.join(assets, 'file.json'))).toBe(false);
    // Only the folder at the top of the root is reserved.
    expect(fs.existsSync(nested)).toBe(false);
  });

  it('leaves sessions alone when no sessions root is given', async () => {
    const manager = new StagingManager(path.join(base, 'content'), path.join(base, 'assets'));

    await manager.purgeAll();

    expect(fs.readdirSync(path.join(base, 'sessions'))).toEqual(['file.json']);
  });
});
