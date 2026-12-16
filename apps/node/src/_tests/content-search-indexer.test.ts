import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { type ContentSearchIndex, type Manifest, type ManifestPage, Slug } from '@core-domain';

import { ContentSearchIndexer } from '../infra/search/content-search-indexer';

describe('ContentSearchIndexer', () => {
  let root: string;
  const now = new Date('2026-12-15T10:00:00Z');
  const dayLater = (days: number) => new Date(now.getTime() + days * 24 * 60 * 60 * 1000);

  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'search-indexer-'));
  });

  afterEach(async () => {
    jest.restoreAllMocks();
    await fs.rm(root, { recursive: true, force: true });
  });

  const page = (route: string, title = route, extra: Partial<ManifestPage> = {}): ManifestPage => ({
    id: route,
    title,
    slug: Slug.fromRoute(route),
    route,
    publishedAt: new Date('2026-12-01T10:00:00Z'),
    ...extra,
  });

  const manifestOf = (pages: ManifestPage[]): Manifest => ({
    sessionId: 's1',
    createdAt: new Date('2026-12-01T10:00:00Z'),
    lastUpdatedAt: new Date('2026-12-01T10:00:00Z'),
    pages,
  });

  const fileOf = (route: string) => {
    const segments = route.replace(/^\/+/, '').split('/');
    const name = segments.pop() ?? 'index';
    return path.join(root, ...segments, `${name}.html`);
  };

  const writePage = async (route: string, text: string) => {
    await fs.mkdir(path.dirname(fileOf(route)), { recursive: true });
    await fs.writeFile(fileOf(route), `<main><p>${text}</p></main>`, 'utf8');
  };

  const readIndex = async (): Promise<ContentSearchIndex> =>
    JSON.parse(await fs.readFile(path.join(root, '_search-index.json'), 'utf8'));

  const sentencesOf = (index: ContentSearchIndex, route: string) =>
    index.entries.find((entry) => entry.route === route)?.sentences;

  const indexer = () => new ContentSearchIndexer(root);

  const readHtmlPages = (spy: jest.SpyInstance) =>
    spy.mock.calls.map(([file]) => String(file)).filter((file) => file.endsWith('.html'));

  describe('full build', () => {
    it('writes a compact index and records when it was fully built', async () => {
      await writePage('/a', 'Alpha.');

      await indexer().build(manifestOf([page('/a')]), 'rev-1', { now });

      const raw = await fs.readFile(path.join(root, '_search-index.json'), 'utf8');
      expect(raw).not.toContain('\n');
      const index = JSON.parse(raw) as ContentSearchIndex;
      expect(index.fullBuiltAt).toBe(now.toISOString());
      expect(index.contentRevision).toBe('rev-1');
      expect(sentencesOf(index, '/a')).toEqual(['Alpha.']);
    });
  });

  describe('incremental build', () => {
    const buildFirst = async (pages: ManifestPage[]) => {
      for (const p of pages) await writePage(p.route, `Old ${p.route}.`);
      await indexer().build(manifestOf(pages), 'rev-1', { now });
    };

    it('extracts only the changed routes and reuses the other entries', async () => {
      const pages = [page('/a'), page('/b'), page('/docs/c')];
      await buildFirst(pages);
      await writePage('/a', 'New a.');
      const readFile = jest.spyOn(fs, 'readFile');

      await indexer().build(manifestOf(pages), 'rev-2', {
        changedRoutes: new Set(['/a']),
        now: dayLater(1),
      });

      expect(readHtmlPages(readFile)).toEqual([fileOf('/a')]);
      const index = await readIndex();
      expect(sentencesOf(index, '/a')).toEqual(['New a.']);
      expect(sentencesOf(index, '/b')).toEqual(['Old /b.']);
      expect(index.contentRevision).toBe('rev-2');
      expect(index.fullBuiltAt).toBe(now.toISOString());
    });

    it('gives the same index as a full build', async () => {
      const pages = [page('/a'), page('/b'), page('/docs/c')];
      await buildFirst(pages);
      await writePage('/b', 'New b. Second sentence.');
      await indexer().build(manifestOf(pages), 'rev-2', {
        changedRoutes: new Set(['/b']),
        now: dayLater(1),
      });
      const incremental = await readIndex();

      await indexer().build(manifestOf(pages), 'rev-2', { now: dayLater(1) });
      const full = await readIndex();

      expect(incremental.entries).toEqual(full.entries);
    });

    it('takes the title of a reused entry from the manifest', async () => {
      await buildFirst([page('/a', 'Old title')]);

      await indexer().build(manifestOf([page('/a', 'New title')]), 'rev-2', {
        changedRoutes: new Set(),
        now: dayLater(1),
      });

      const index = await readIndex();
      expect(index.entries.find((entry) => entry.route === '/a')?.title).toBe('New title');
    });

    it('drops the page that left the manifest and extracts a new one that was not announced', async () => {
      await buildFirst([page('/a'), page('/b')]);
      await writePage('/c', 'Brand new.');

      await indexer().build(manifestOf([page('/a'), page('/c')]), 'rev-2', {
        changedRoutes: new Set(),
        now: dayLater(1),
      });

      const index = await readIndex();
      expect(index.entries.map((entry) => entry.route)).toEqual(['/a', '/c']);
      expect(sentencesOf(index, '/c')).toEqual(['Brand new.']);
    });

    it('always extracts again the index pages, whose content lists other pages', async () => {
      const pages = [
        page('/a'),
        page('/docs/index'),
        page('/docs', 'Docs', { isCustomIndex: true }),
      ];
      await buildFirst(pages);
      await writePage('/docs/index', 'New listing.');
      await writePage('/docs', 'New custom.');

      await indexer().build(manifestOf(pages), 'rev-2', {
        changedRoutes: new Set(),
        now: dayLater(1),
      });

      const index = await readIndex();
      expect(sentencesOf(index, '/docs/index')).toEqual(['New listing.']);
      expect(sentencesOf(index, '/docs')).toEqual(['New custom.']);
      expect(sentencesOf(index, '/a')).toEqual(['Old /a.']);
    });
  });

  describe('fallback on a full build', () => {
    const pages = [page('/a'), page('/b')];

    const givenIndexThenChangeEveryPage = async () => {
      for (const p of pages) await writePage(p.route, `Old ${p.route}.`);
      await indexer().build(manifestOf(pages), 'rev-1', { now });
      for (const p of pages) await writePage(p.route, `New ${p.route}.`);
    };

    const expectEveryPageExtracted = async () => {
      const index = await readIndex();
      expect(sentencesOf(index, '/a')).toEqual(['New /a.']);
      expect(sentencesOf(index, '/b')).toEqual(['New /b.']);
    };

    it('when there is no previous index', async () => {
      for (const p of pages) await writePage(p.route, `New ${p.route}.`);

      await indexer().build(manifestOf(pages), 'rev-1', {
        changedRoutes: new Set(),
        now,
      });

      await expectEveryPageExtracted();
    });

    it('when the previous index is unreadable', async () => {
      await givenIndexThenChangeEveryPage();
      await fs.writeFile(path.join(root, '_search-index.json'), '{not json', 'utf8');

      await indexer().build(manifestOf(pages), 'rev-2', {
        changedRoutes: new Set(),
        now: dayLater(1),
      });

      await expectEveryPageExtracted();
    });

    it('when the previous index has no entries list', async () => {
      await givenIndexThenChangeEveryPage();
      await fs.writeFile(path.join(root, '_search-index.json'), '{"builtAt":"x"}', 'utf8');

      await indexer().build(manifestOf(pages), 'rev-2', {
        changedRoutes: new Set(),
        now: dayLater(1),
      });

      await expectEveryPageExtracted();
    });

    it('when the last full build is a week old', async () => {
      await givenIndexThenChangeEveryPage();

      await indexer().build(manifestOf(pages), 'rev-2', {
        changedRoutes: new Set(),
        now: dayLater(7),
      });

      await expectEveryPageExtracted();
      expect((await readIndex()).fullBuiltAt).toBe(dayLater(7).toISOString());
    });

    it('when the previous index does not record its last full build', async () => {
      await givenIndexThenChangeEveryPage();
      const previous = await readIndex();
      delete previous.fullBuiltAt;
      await fs.writeFile(path.join(root, '_search-index.json'), JSON.stringify(previous), 'utf8');

      await indexer().build(manifestOf(pages), 'rev-2', {
        changedRoutes: new Set(),
        now: dayLater(1),
      });

      await expectEveryPageExtracted();
    });

    it('when the previous index has a recent full build but no entries list', async () => {
      await givenIndexThenChangeEveryPage();
      await fs.writeFile(
        path.join(root, '_search-index.json'),
        JSON.stringify({ builtAt: now.toISOString(), fullBuiltAt: now.toISOString() }),
        'utf8'
      );

      await indexer().build(manifestOf(pages), 'rev-2', {
        changedRoutes: new Set(),
        now: dayLater(1),
      });

      await expectEveryPageExtracted();
    });

    it('when the date of the last full build cannot be read', async () => {
      await givenIndexThenChangeEveryPage();
      const previous = await readIndex();
      previous.fullBuiltAt = 'not a date';
      await fs.writeFile(path.join(root, '_search-index.json'), JSON.stringify(previous), 'utf8');

      await indexer().build(manifestOf(pages), 'rev-2', {
        changedRoutes: new Set(),
        now: dayLater(1),
      });

      await expectEveryPageExtracted();
    });

    it('when the last full build is in the future', async () => {
      await givenIndexThenChangeEveryPage();

      await indexer().build(manifestOf(pages), 'rev-2', {
        changedRoutes: new Set(),
        now: dayLater(-3),
      });

      await expectEveryPageExtracted();
    });
    it('keeps the incremental build one day before the week', async () => {
      await givenIndexThenChangeEveryPage();

      await indexer().build(manifestOf(pages), 'rev-2', {
        changedRoutes: new Set(),
        now: dayLater(6),
      });

      expect(sentencesOf(await readIndex(), '/a')).toEqual(['Old /a.']);
    });
  });
});
