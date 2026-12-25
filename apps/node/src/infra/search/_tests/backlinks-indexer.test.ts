import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { type ContentBacklinks, type Manifest, type ManifestPage } from '@core-domain';

import { BACKLINKS_FILE, BacklinksIndexer } from '../backlinks-indexer';

const page = (route: string, extra: Partial<ManifestPage> = {}) =>
  ({ route, title: route, ...extra }) as ManifestPage;
const manifest = (...pages: ManifestPage[]) => ({ pages }) as unknown as Manifest;
const link = (href: string) => `<a class="wikilink" href="${href}">x</a>`;

describe('BacklinksIndexer', () => {
  let root: string;

  const write = async (file: string, html: string) => {
    await fs.mkdir(path.dirname(path.join(root, file)), { recursive: true });
    await fs.writeFile(path.join(root, file), html, 'utf8');
  };
  const read = async (): Promise<ContentBacklinks> =>
    JSON.parse(await fs.readFile(path.join(root, BACKLINKS_FILE), 'utf8'));

  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'backlinks-'));
    await write('a.html', link('/b') + link('/b#section') + link('/a') + link('/assets/x.png'));
    await write('b.html', link('/a') + link('/dir/c%C3%A9') + link('https://example.com/a'));
    await write('dir/cé.html', link('/b?x=1') + link('/unpublished'));
    await write('dir/index.html', link('/a') + link('/b'));
  });

  afterEach(async () => {
    await fs.rm(root, { recursive: true, force: true });
  });

  const all = manifest(page('/a'), page('/b'), page('/dir/cé'), page('/dir/index'));

  it('lists the pages that link to each page, once, without index pages or itself', async () => {
    await new BacklinksIndexer(root).build(all, 100, 'rev-1');

    expect(await read()).toEqual({
      contentRevision: 'rev-1',
      pages: {
        '/a': { backlinks: ['/b'] },
        '/b': { backlinks: ['/a', '/dir/cé'] },
        '/dir/cé': { backlinks: ['/b'] },
      },
    });
  });

  it('reads what a custom index says, not the page list generated around it', async () => {
    await write(
      'dir/index.html',
      link('/a') +
        '<a class="index-link" href="/b">b</a><a class="index-link" href="/dir/index">d</a>'
    );

    await new BacklinksIndexer(root).build(
      manifest(page('/a'), page('/b'), page('/dir/index', { isCustomIndex: true })),
      100
    );

    expect((await read()).pages).toEqual({
      '/a': { backlinks: ['/b', '/dir/index'] },
      '/b': { backlinks: ['/a'] },
    });
  });

  it('forgets the links of a page that is no longer published', async () => {
    await new BacklinksIndexer(root).build(all, 100);

    await new BacklinksIndexer(root).build(manifest(page('/a'), page('/b')), 100);

    expect((await read()).pages).toEqual({
      '/a': { backlinks: ['/b'] },
      '/b': { backlinks: ['/a'] },
    });
  });

  it('cuts a list at the limit and says so', async () => {
    await new BacklinksIndexer(root).build(all, 1);

    expect((await read()).pages['/b']).toEqual({ backlinks: ['/a'], truncated: true });
  });

  it('removes the file when the limit is 0', async () => {
    await new BacklinksIndexer(root).build(all, 100);

    await new BacklinksIndexer(root).build(all, 0);

    await expect(read()).rejects.toThrow('ENOENT');
  });
});
