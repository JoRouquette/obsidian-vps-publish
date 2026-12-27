import { buildExportDefinitions } from '../build-export-definitions';

describe('buildExportDefinitions', () => {
  const document = {
    filters: 'file.inFolder("a")',
    formulas: { moi: 'this.file.name' },
    views: [
      { type: 'table', name: 'A', limit: 3, groupBy: { property: 'cat' }, order: ['file.name'] },
      { type: 'cards', name: 'B' },
    ],
  };

  it('keeps one table view per definition, without its limit', () => {
    const result = buildExportDefinitions(document, 'export');

    expect(result?.skippedViews).toEqual(['B']);
    expect(result?.views).toHaveLength(1);
    expect(result?.views[0]).toMatchObject({
      viewName: 'A',
      limit: 3,
      groupProperty: 'note.cat',
      definition: {
        filters: 'file.inFolder("a")',
        formulas: { moi: 'this.file.name' },
        views: [{ type: 'export', name: 'Export VPS - A', order: ['file.name'] }],
      },
    });
    expect(result?.views[0].definition['views']).not.toEqual(
      expect.arrayContaining([expect.objectContaining({ limit: 3 })])
    );
  });

  it('keeps the grouping, the order and the filters of the view', () => {
    const view = {
      type: 'table',
      name: 'G',
      groupBy: { property: 'cat', direction: 'DESC' },
      groupOrder: ['b', 'a'],
      sort: [{ property: 'file.name', direction: 'ASC' }],
      filters: 'x',
    };

    const result = buildExportDefinitions({ views: [view] }, 'export');

    expect(result?.views[0].definition['views']).toEqual([
      { ...view, type: 'export', name: 'Export VPS - G' },
    ]);
  });

  it('rejects an unknown format', () => {
    expect(buildExportDefinitions('text', 'export')).toBeNull();
    expect(buildExportDefinitions({ views: ['x'] }, 'export')).toBeNull();
  });
});
