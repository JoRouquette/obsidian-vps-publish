import { buildBasePage } from '../build-base-page';
import { locateBaseFolder } from '../locate-base-folder';

const options = {
  publishedPaths: new Set(['p/b.md', 'p/c.md']),
  excludedPropertyKeys: [],
  excludedTags: [],
  cleanupRules: [],
  resolveLink: () => ({}),
};

const view = {
  name: 'V',
  columns: [{ id: 'note.x', name: 'x' }],
  rows: ['private/a.md', 'p/b.md', 'p/c.md'].map((path) => ({
    path,
    cells: [{ kind: 'text' as const, value: path.slice(-4, -3) }],
  })),
  limit: 1,
};

describe('buildBasePage', () => {
  it('applies the limit after removing unpublished rows', () => {
    const { content } = buildBasePage([view], options);

    expect(content).toContain('<td>b</td>');
    expect(content).not.toContain('<td>a</td>');
    expect(content).not.toContain('<td>c</td>');
  });

  it('is deterministic', () => {
    expect(buildBasePage([view], options)).toEqual(buildBasePage([view], options));
  });
});

describe('locateBaseFolder', () => {
  const node = (id: string, segment: string, vaultFolder?: string, children?: unknown[]) =>
    ({ id, segment, vaultFolder, children }) as never;
  const tree = { roots: [node('r', '', 'pub', [node('c', 'sub', 'pub/sub')])] };

  it('picks the deepest published folder', () => {
    expect(locateBaseFolder('pub/sub/x.base', tree, 'v')).toMatchObject({
      relativePath: 'x.base',
      folderConfig: { id: 'c', routeBase: '//sub' },
    });
  });

  it('rejects a base outside every published folder', () => {
    expect(locateBaseFolder('public/x.base', tree, 'v')).toBeNull();
  });
});
