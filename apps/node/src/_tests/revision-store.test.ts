import { randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { RevisionStore } from '../infra/filesystem/revision-store';

describe('RevisionStore', () => {
  let tmpDir: string;
  let contentRoot: string;
  let assetsRoot: string;

  const store = (enabled = true, keep = 3): RevisionStore => {
    const revisions = new RevisionStore(
      { contentRoot: () => contentRoot, assetsRoot: () => assetsRoot },
      { enabled, keep }
    );
    revisions.initialize(randomUUID);
    return revisions;
  };

  const write = async (file: string, text: string): Promise<void> => {
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, text);
  };

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'revisions-'));
    contentRoot = path.join(tmpDir, 'content');
    assetsRoot = path.join(tmpDir, 'assets');
    await write(path.join(contentRoot, '_manifest.json'), '{}');
    await write(path.join(contentRoot, 'blog', 'page.html'), 'page');
    await write(path.join(contentRoot, '.admin', 'history'), 'history');
    await write(path.join(assetsRoot, 'image.png'), 'image');
  });

  afterEach(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it('moves an existing publication into a first revision, and back when disabled', async () => {
    const enabled = store();
    const first = enabled.currentRevision()!;

    expect(await fs.readFile(path.join(enabled.contentRoot(), 'blog', 'page.html'), 'utf8')).toBe(
      'page'
    );
    expect(await fs.readFile(path.join(enabled.assetsRoot(), 'image.png'), 'utf8')).toBe('image');
    expect((await fs.readdir(contentRoot)).sort()).toEqual(['.admin', '.revisions']);

    const disabled = store(false);

    expect(disabled.contentRoot()).toBe(contentRoot);
    expect(await fs.readFile(path.join(contentRoot, 'blog', 'page.html'), 'utf8')).toBe('page');
    expect(await fs.readFile(path.join(assetsRoot, 'image.png'), 'utf8')).toBe('image');
    expect(disabled.list().map((r) => r.revision)).not.toContain(first);
    expect(store().currentRevision()).not.toBeNull();
  });

  it('finishes an interrupted migration', async () => {
    const revision = randomUUID();
    await write(
      path.join(contentRoot, '.revisions', 'migration.json'),
      JSON.stringify({ direction: 'enable', revision })
    );
    // The manifest was moved before the stop.
    await write(path.join(contentRoot, '.revisions', revision, '_manifest.json'), '{}');
    await fs.rm(path.join(contentRoot, '_manifest.json'));

    const revisions = store();

    expect(revisions.currentRevision()).toBe(revision);
    expect((await fs.readdir(revisions.contentRoot())).sort()).toEqual(['_manifest.json', 'blog']);
  });

  it('leaves the served files untouched when a new revision changes one of them', async () => {
    const revisions = store();
    const served = path.join(revisions.contentRoot(), 'blog', 'page.html');
    const next = randomUUID();
    const building = await revisions.prepare(next);
    const replacement = path.join(building.contentRoot, 'replacement');
    await fs.writeFile(replacement, 'changed');
    await fs.rename(replacement, path.join(building.contentRoot, 'blog', 'page.html'));

    expect(await fs.readFile(served, 'utf8')).toBe('page');

    await revisions.publish(next);

    expect(await fs.readFile(path.join(revisions.contentRoot(), 'blog', 'page.html'), 'utf8')).toBe(
      'changed'
    );
  });

  it('refuses to start on an invalid pointer while revisions exist', async () => {
    store();
    await fs.writeFile(path.join(contentRoot, '.revisions', 'current.json'), '{');

    expect(() => store()).toThrow('invalid revision pointer');
  });

  it('refuses to serve or restore a revision that is unknown or malformed', () => {
    const revisions = store();

    expect(() => revisions.rollback(randomUUID())).toThrow('not available');
    expect(() => revisions.revisionRoots('../../etc')).toThrow('not available');
  });

  it('cancels the pending publications on rollback and settles the served one at start', () => {
    const revisions = store();
    const current = revisions.currentRevision()!;
    revisions.writeIntent('pending', { targetRevision: randomUUID(), status: 'pending' });
    revisions.writeIntent('served', { targetRevision: current, status: 'pending' });

    expect(store().readIntent('served')?.status).toBe('switched');

    revisions.rollback(current);

    expect(revisions.readIntent('pending')?.status).toBe('cancelled');
  });

  it('drops every revision on purge and starts again empty', async () => {
    const revisions = store();

    await revisions.purge();

    expect(revisions.currentRevision()).toBeNull();
    expect(revisions.list()).toEqual([]);
    expect(store().currentRevision()).toBeNull();
    expect(await fs.readdir(path.join(assetsRoot, '.revisions'))).toEqual([]);
  });

  const enabledStore = () =>
    new RevisionStore(
      { contentRoot: () => contentRoot, assetsRoot: () => assetsRoot },
      { enabled: true, keep: 3 }
    );

  it('finishes a purge interrupted after its pointer was written', async () => {
    const revisions = store();
    const removed = revisions.currentRevision()!;
    await write(
      path.join(contentRoot, '.revisions', 'current.json'),
      JSON.stringify({
        schemaVersion: 1,
        state: 'empty',
        revision: null,
        previousRevision: null,
        switchedAt: new Date().toISOString(),
      })
    );

    const restarted = store();

    expect(restarted.currentRevision()).toBeNull();
    expect(restarted.list()).toEqual([]);
    await expect(fs.stat(path.join(contentRoot, '.revisions', removed))).rejects.toThrow();
  });

  it('starts again after a stop inside the very first publication', async () => {
    const revisions = enabledStore();
    revisions.initialize(randomUUID);
    const revision = randomUUID();
    const building = await revisions.prepare(revision);
    await fs.writeFile(path.join(building.contentRoot, 'page.html'), 'first');
    jest
      .spyOn(revisions as unknown as { switchPointer: () => void }, 'switchPointer')
      .mockImplementation(() => {
        throw new Error('stopped');
      });
    await expect(revisions.publish(revision)).rejects.toThrow('stopped');

    expect(() => enabledStore().initialize(randomUUID)).not.toThrow();
  });

  it('refuses to seal an interrupted promotion', async () => {
    await fs.mkdir(contentRoot, { recursive: true });
    await fs.writeFile(path.join(contentRoot, 'page.html'), 'half');
    await fs.writeFile(path.join(contentRoot, '.promotion-intent.json'), '{}');

    expect(() => enabledStore().initialize(randomUUID)).toThrow('interrupted');
  });

  it('refuses a publication written outside the served revision', async () => {
    await fs.mkdir(contentRoot, { recursive: true });
    await fs.writeFile(path.join(contentRoot, 'page.html'), 'first');
    enabledStore().initialize(randomUUID);
    await fs.writeFile(path.join(contentRoot, 'page.html'), 'from an older image');

    expect(() => enabledStore().initialize(randomUUID)).toThrow('outside the served revision');
  });

  it('removes a revision folder left without its marker', async () => {
    await fs.mkdir(contentRoot, { recursive: true });
    await fs.writeFile(path.join(contentRoot, 'page.html'), 'first');
    enabledStore().initialize(randomUUID);
    const orphan = path.join(contentRoot, '.revisions', randomUUID());
    await fs.mkdir(orphan, { recursive: true });

    enabledStore().initialize(randomUUID);

    await expect(fs.stat(orphan)).rejects.toThrow('ENOENT');
  });

  it('leaves session files of older versions out of the first revision', async () => {
    const legacy = `${randomUUID()}.json`;
    await fs.mkdir(contentRoot, { recursive: true });
    await fs.writeFile(path.join(contentRoot, 'page.html'), 'first');
    await fs.writeFile(path.join(contentRoot, legacy), '{}');
    const revisions = enabledStore();

    revisions.initialize(randomUUID);

    await expect(fs.stat(path.join(revisions.contentRoot(), legacy))).rejects.toThrow('ENOENT');
  });

  it('refuses to move the sessions into a revision', () => {
    const revisions = new RevisionStore(
      { contentRoot: () => contentRoot, assetsRoot: () => assetsRoot },
      { enabled: true, keep: 3, privateRoots: [path.join(contentRoot, 'sessions')] }
    );

    expect(() => revisions.initialize(randomUUID)).toThrow('SESSIONS_ROOT');
  });

  it('refuses published roots that contain one another', () => {
    assetsRoot = path.join(contentRoot, 'assets');

    expect(() => store()).toThrow('not to overlap');
  });
});
