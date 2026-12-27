import type { BaseView } from '@core-domain/entities/base-view';
import type { PublishableNote } from '@core-domain/entities/publishable-note';

import { BaseNotFoundError } from '../lib/bases/base-not-found.error';
import { buildBasePages, type BuildBasePagesParams } from '../lib/bases/build-base-pages';

const logger = {
  child: () => logger,
  debug: jest.fn(),
  info: jest.fn(),
  warn: jest.fn(),
  error: jest.fn(),
};

const view: BaseView = {
  name: 'x',
  columns: [{ id: 'file.name', name: 'Nom' }],
  rows: [
    { path: 'pub/a.md', cells: [{ kind: 'text', value: 'a' }] },
    { path: 'private/secret.md', cells: [{ kind: 'text', value: 'secret' }] },
  ],
};

const note = {
  noteId: 'n',
  vaultPath: 'pub/a.md',
  relativePath: 'a.md',
  folderConfig: { id: 'f', vaultFolder: 'pub', routeBase: '/pub' },
} as unknown as PublishableNote;

function params(overrides: Partial<BuildBasePagesParams> = {}): BuildBasePagesParams {
  return {
    basePaths: ['pub/liste.base'],
    routeTree: { roots: [{ id: 'f', segment: 'pub', vaultFolder: 'pub' }] } as never,
    vpsId: 'v',
    notes: [note],
    excludedPropertyKeys: [],
    excludedTags: [],
    cleanupRules: [{ id: 'r1' } as never],
    host: {
      versionStatus: () => 'tested',
      isViewRegistered: () => true,
      uncachedMarkdownCount: () => 0,
      onVaultChange: () => () => {},
      renderView: () => ({ delivery: Promise.resolve(view), dispose: () => {} }),
    },
    readBaseDocument: async () => ({ views: [{ type: 'table', name: 'Liste' }] }),
    resolveLink: () => ({}),
    generateId: () => 'id',
    logger: logger as unknown as BuildBasePagesParams['logger'],
    ...overrides,
  };
}

describe('buildBasePages', () => {
  it('builds a page without the unpublished rows', async () => {
    const { pages, failures } = await buildBasePages(params());

    expect(failures).toEqual([]);
    expect(pages).toHaveLength(1);
    expect(pages[0]).toMatchObject({
      title: 'liste',
      vaultPath: 'pub/liste.base',
      relativePath: 'liste.base',
      frontmatter: { flat: {}, tags: [] },
      folderConfig: { ignoredCleanupRuleIds: ['r1'] },
    });
    expect(pages[0].content).toContain('## Liste');
    expect(JSON.stringify(pages[0])).not.toContain('secret');
  });

  it('publishes a base when no note is published', async () => {
    const { pages } = await buildBasePages(params({ notes: [] }));

    expect(pages).toHaveLength(1);
  });

  it('leaves the route to the note that already has it', async () => {
    const { pages, failures } = await buildBasePages(params({ basePaths: ['pub/a.base'] }));

    expect(pages).toEqual([]);
    expect(failures).toEqual([{ basePath: 'pub/a.base', reason: 'route-taken' }]);
  });

  it('refuses a base that would take the slug of a note of the same folder', async () => {
    const nested = { ...note, vaultPath: 'pub/x/Liste.md', relativePath: 'x/Liste.md' };

    const { pages, failures } = await buildBasePages(params({ notes: [nested] }));

    expect(pages).toEqual([]);
    expect(failures).toEqual([{ basePath: 'pub/liste.base', reason: 'route-taken' }]);
  });

  it('passes the grouping and the limit of the view on to the page', async () => {
    const grouped: BaseView = {
      name: 'x',
      columns: [{ id: 'file.name', name: 'Nom' }],
      rows: ['a', 'b'].map((name) => ({
        path: `pub/${name}.md`,
        cells: [{ kind: 'text', value: `row-${name}` }],
      })),
      groups: [{ key: { kind: 'text', value: 'witness' }, rowPaths: ['pub/a.md', 'pub/b.md'] }],
    };

    const { pages } = await buildBasePages(
      params({
        notes: [note, { ...note, vaultPath: 'pub/b.md', relativePath: 'b.md' }],
        excludedPropertyKeys: ['hidden'],
        host: {
          ...params().host,
          renderView: () => ({ delivery: Promise.resolve(grouped), dispose: () => {} }),
        },
        readBaseDocument: async () => ({
          views: [{ type: 'table', name: 'L', limit: 1, groupBy: { property: 'hidden' } }],
        }),
      })
    );

    expect(pages[0].content).toContain('row&#45;a');
    expect(pages[0].content).not.toContain('row&#45;b');
    expect(pages[0].content).not.toContain('witness');
  });

  it('reports a missing file apart from an unreadable one', async () => {
    const { failures } = await buildBasePages(
      params({
        readBaseDocument: async () => {
          throw new BaseNotFoundError();
        },
      })
    );

    expect(failures).toEqual([{ basePath: 'pub/liste.base', reason: 'missing' }]);
  });

  it.each([
    ['not-published-folder', { basePaths: ['private/x.base'] }],
    [
      'read',
      {
        readBaseDocument: async () => {
          throw new Error('secret');
        },
      },
    ],
    ['format', { readBaseDocument: async () => 'secret' }],
    ['no-table-view', { readBaseDocument: async () => ({ views: [{ type: 'cards' }] }) }],
  ])('reports %s', async (reason, overrides) => {
    const { pages, failures } = await buildBasePages(params(overrides));

    expect(pages).toEqual([]);
    expect(failures).toEqual([expect.objectContaining({ reason })]);
    expect(JSON.stringify(failures)).not.toContain('secret');
  });
});
