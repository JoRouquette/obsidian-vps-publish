import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { StagingManager } from '../infra/filesystem/staging-manager';

describe('StagingManager - mass deletion guard', () => {
  let tmpDir: string;
  let contentRoot: string;
  let stagingManager: StagingManager;
  const sessionId = 'session-2';
  const now = new Date().toISOString();

  const page = (name: string, folder = 'notes'): object => ({
    id: name,
    title: name,
    route: `/${folder}/${name}`,
    slug: { value: name },
    publishedAt: now,
    vaultPath: `${name}.md`,
  });

  const writeManifest = async (dir: string, sid: string, pages: object[]): Promise<void> => {
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(
      path.join(dir, '_manifest.json'),
      JSON.stringify({ sessionId: sid, createdAt: now, lastUpdatedAt: now, pages, assets: [] })
    );
  };

  const promotedRoutes = async (): Promise<string[]> => {
    const raw = await fs.readFile(path.join(contentRoot, '_manifest.json'), 'utf8');
    return (JSON.parse(raw).pages as { route: string }[]).map((p) => p.route).sort();
  };

  const promote = (
    keptRoutes: string[],
    guard: { maxRatio?: number; emptyVault?: boolean; allowed?: boolean } = {}
  ) =>
    stagingManager.promoteSession(sessionId, keptRoutes, undefined, undefined, undefined, {
      deletionGuard: { maxRatio: 0.5, emptyVault: false, allowed: false, ...guard },
    });

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'mass-delete-'));
    contentRoot = path.join(tmpDir, 'content');
    stagingManager = new StagingManager(contentRoot, path.join(tmpDir, 'assets'));
    await writeManifest(contentRoot, 'session-1', [page('a'), page('b'), page('c'), page('d')]);
    await writeManifest(stagingManager.contentStagingPath(sessionId), sessionId, []);
  });

  afterEach(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it('refuses to remove more than the allowed share and leaves production untouched', async () => {
    const before = await fs.readFile(path.join(contentRoot, '_manifest.json'), 'utf8');

    await expect(promote(['/notes/a'])).rejects.toThrow(/^MASS_DELETE_BLOCKED: 3 of 4/);

    await expect(fs.readFile(path.join(contentRoot, '_manifest.json'), 'utf8')).resolves.toBe(
      before
    );
  });

  // A publication that only removes notes sends none, so it stages no manifest.
  const promoteWithoutNote = async (keptRoutes: string[]) => {
    await fs.rm(stagingManager.contentStagingPath(sessionId), { recursive: true, force: true });
    return stagingManager.promoteSession(sessionId, keptRoutes, undefined, undefined, undefined, {
      allowEmptyStaging: true,
      deletionGuard: { maxRatio: 0.5, emptyVault: false, allowed: false },
    });
  };

  it('removes the pages of a publication that sends no note', async () => {
    await promoteWithoutNote(['/notes/a', '/notes/b', '/notes/c']);

    expect(await promotedRoutes()).toEqual(['/notes/a', '/notes/b', '/notes/c']);
  });

  it('keeps the guard on a publication that sends no note', async () => {
    await expect(promoteWithoutNote(['/notes/a'])).rejects.toThrow(/^MASS_DELETE_BLOCKED: 3 of 4/);
  });

  it('still refuses a missing staging manifest without a list of vault notes', async () => {
    await fs.rm(stagingManager.contentStagingPath(sessionId), { recursive: true, force: true });

    await expect(promote(['/notes/a', '/notes/b'])).rejects.toThrow(/Staging manifest not found/);
  });

  it('promotes the same publication once confirmed', async () => {
    await promote(['/notes/a'], { allowed: true });

    expect(await promotedRoutes()).toEqual(['/notes/a']);
  });

  it('lets a removal within the share through', async () => {
    await promote(['/notes/a', '/notes/b']);

    expect(await promotedRoutes()).toEqual(['/notes/a', '/notes/b']);
  });

  it('refuses an empty vault list, whatever the share', async () => {
    await expect(
      promote(['/notes/a', '/notes/b', '/notes/c'], { emptyVault: true })
    ).rejects.toThrow(/list of vault notes is empty/);
  });

  it('does not count the pages of a renamed folder', async () => {
    await writeManifest(
      stagingManager.contentStagingPath(sessionId),
      sessionId,
      ['a', 'b', 'c', 'd'].map((name) => page(name, 'renamed'))
    );

    await promote(['/renamed/a', '/renamed/b', '/renamed/c', '/renamed/d']);

    expect(await promotedRoutes()).toHaveLength(4);
  });

  it('is disabled by a ratio of 0', async () => {
    await promote([], { maxRatio: 0, emptyVault: true });

    expect(await promotedRoutes()).toEqual([]);
  });
});
