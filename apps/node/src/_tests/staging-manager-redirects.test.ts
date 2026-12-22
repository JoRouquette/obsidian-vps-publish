import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { type LoggerPort, type Manifest, type ManifestPage, Slug } from '@core-domain';

import { StagingManager } from '../infra/filesystem/staging-manager';

const SESSION = 'session-redirects';
const NOW = new Date('2026-12-22T10:00:00.000Z');

const page = (relativePath: string, route: string): ManifestPage => ({
  id: relativePath,
  title: relativePath,
  route,
  slug: Slug.from(route.split('/').pop() ?? 'index'),
  publishedAt: NOW,
  relativePath,
});

const manifest = (pages: ManifestPage[], canonicalMap?: Record<string, string>): Manifest => ({
  sessionId: SESSION,
  createdAt: NOW,
  lastUpdatedAt: NOW,
  pages,
  canonicalMap,
});

describe('StagingManager redirects on an incremental publication', () => {
  let root: string;
  let contentRoot: string;
  let stagingManager: StagingManager;
  let warnings: string[];

  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'redirects-test-'));
    contentRoot = path.join(root, 'content');
    await fs.mkdir(contentRoot, { recursive: true });
    warnings = [];
    const logger = {
      debug: () => undefined,
      info: () => undefined,
      error: () => undefined,
      warn: (message: string) => warnings.push(message),
      child: () => logger,
    } as unknown as LoggerPort;
    stagingManager = new StagingManager(contentRoot, path.join(root, 'assets'), logger);
  });

  afterEach(async () => {
    await fs.rm(root, { recursive: true, force: true });
  });

  const writeManifest = async (directory: string, value: Manifest): Promise<void> => {
    await fs.mkdir(directory, { recursive: true });
    await fs.writeFile(path.join(directory, '_manifest.json'), JSON.stringify(value));
  };

  const promote = async (
    production: Manifest,
    staged: Manifest,
    vaultRoutes: string[]
  ): Promise<Manifest> => {
    await writeManifest(contentRoot, production);
    await writeManifest(stagingManager.contentStagingPath(SESSION), staged);
    await stagingManager.promoteSession(SESSION, vaultRoutes);
    return JSON.parse(await fs.readFile(path.join(contentRoot, '_manifest.json'), 'utf-8'));
  };

  it('keeps a redirect whose target is not sent again', async () => {
    const result = await promote(
      manifest([page('A.md', '/new-a'), page('B.md', '/b')], { '/old-a': '/new-a' }),
      manifest([page('B.md', '/b')]),
      ['/new-a', '/b']
    );

    expect(result.canonicalMap).toEqual({ '/old-a': '/new-a' });
  });

  it('adds a redirect for a page whose route changes', async () => {
    const result = await promote(
      manifest([page('A.md', '/a'), page('B.md', '/b')]),
      manifest([page('A.md', '/folder/a')]),
      ['/folder/a', '/b']
    );

    expect(result.canonicalMap).toEqual({ '/a': '/folder/a' });
  });

  it('drops a redirect whose target leaves the vault', async () => {
    const result = await promote(
      manifest([page('A.md', '/new-a'), page('B.md', '/b')], { '/old-a': '/new-a' }),
      manifest([page('B.md', '/b')]),
      ['/b']
    );

    expect(result.canonicalMap).toBeUndefined();
  });

  it('reports as deleted only the pages that leave the site', async () => {
    await promote(
      manifest([page('A.md', '/a'), page('B.md', '/b'), page('C.md', '/c')]),
      manifest([page('B.md', '/b')]),
      ['/a', '/b']
    );

    expect(warnings.filter((message) => message === 'Page deleted')).toHaveLength(1);
  });

  const note = (vaultPath: string, relativePath: string, route: string): ManifestPage => ({
    ...page(relativePath, route),
    id: vaultPath,
    vaultPath,
  });

  it('does not redirect between pages that share a relative path in two folders', async () => {
    const blog = note('Blog/intro.md', 'intro.md', '/blog/intro');
    const docs = note('Docs/intro.md', 'intro.md', '/docs/intro');
    const routes = ['/blog/intro', '/docs/intro'];

    const first = await promote(manifest([blog, docs]), manifest([]), routes);
    const second = await promote(first, manifest([blog]), routes);

    expect(first.canonicalMap).toBeUndefined();
    expect(second.canonicalMap).toBeUndefined();
  });

  it('drops a redirect whose source route belongs to a page again', async () => {
    const result = await promote(
      manifest([note('A.md', 'A.md', '/folder/a')], { '/a': '/folder/a' }),
      manifest([note('C.md', 'C.md', '/a')]),
      ['/folder/a', '/a']
    );

    expect(result.canonicalMap).toBeUndefined();
  });

  it('does not build a redirect loop when two pages swap their routes', async () => {
    const result = await promote(
      manifest([note('A.md', 'A.md', '/a'), note('B.md', 'B.md', '/b')]),
      manifest([note('A.md', 'A.md', '/b'), note('B.md', 'B.md', '/a')]),
      ['/a', '/b']
    );

    expect(result.canonicalMap).toBeUndefined();
  });

  it('redirects a note whose vault folder is renamed, when its relative path is unique', async () => {
    const result = await promote(
      manifest([note('Old/A.md', 'A.md', '/old/a')]),
      manifest([note('New/A.md', 'A.md', '/new/a')]),
      ['/new/a']
    );

    expect(result.canonicalMap).toEqual({ '/old/a': '/new/a' });
  });
});
