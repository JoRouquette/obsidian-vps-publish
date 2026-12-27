import { filterBaseView } from '../filter-base-view';
import { PRIVATE, publishedPaths, text, view } from './base-view.fixtures';

const options = { publishedPaths, excludedPropertyKeys: [] as string[] };

describe('filterBaseView', () => {
  it('removes the rows of unpublished notes (FR-011)', () => {
    const input = view(['file.name'], {
      'Public/A.md': [text('A')],
      [`Prive/${PRIVATE}.md`]: [text(PRIVATE)],
    });

    const result = filterBaseView(input, options);

    expect(result.rows.map((row) => row.path)).toEqual(['Public/A.md']);
    expect(JSON.stringify(result)).not.toContain(PRIVATE);
  });

  it('applies the limit after removing unpublished rows (FR-005)', () => {
    const input = view(['file.name'], {
      [`Prive/${PRIVATE}.md`]: [text(PRIVATE)],
      'Public/A.md': [text('A')],
      'Public/B.md': [text('B')],
      'Public/C.md': [text('C')],
    });

    const result = filterBaseView({ ...input, limit: 2 }, options);

    expect(result.rows.map((row) => row.path)).toEqual(['Public/A.md', 'Public/B.md']);
  });

  it('drops groups left without a published row', () => {
    const input = view(['file.name'], {
      'Public/A.md': [text('A')],
      [`Prive/${PRIVATE}.md`]: [text('x')],
    });

    const result = filterBaseView(
      {
        ...input,
        groupProperty: 'note.cat',
        groups: [
          { key: text('visible'), rowPaths: ['Public/A.md'] },
          { key: text(PRIVATE), rowPaths: [`Prive/${PRIVATE}.md`] },
        ],
      },
      options
    );

    expect(result.groups).toEqual([{ key: text('visible'), rowPaths: ['Public/A.md'] }]);
    expect(JSON.stringify(result)).not.toContain(PRIVATE);
  });

  it.each(['file.folder', 'file.path', undefined])(
    'publishes no group for the property %s',
    (groupProperty) => {
      const input = view(['file.name'], { 'Public/A.md': [text('A')] });

      const result = filterBaseView(
        { ...input, groupProperty, groups: [{ key: text(PRIVATE), rowPaths: ['Public/A.md'] }] },
        options
      );

      expect(result.groups).toBeUndefined();
      expect(JSON.stringify(result)).not.toContain(PRIVATE);
    }
  );

  it('removes excluded properties and their cells (FR-013)', () => {
    const input = view(['file.name', 'note.Statut-Secret'], {
      'Public/A.md': [text('A'), text(PRIVATE)],
    });

    const result = filterBaseView(input, {
      publishedPaths,
      excludedPropertyKeys: ['statut secret'],
    });

    expect(result.columns.map((column) => column.id)).toEqual(['file.name']);
    expect(JSON.stringify(result)).not.toContain(PRIVATE);
  });

  it.each(['tags', 'aliases'])('removes file.%s when that property is excluded', (key) => {
    const input = view([`file.${key}`], { 'Public/A.md': [text(PRIVATE)] });

    const result = filterBaseView(input, { publishedPaths, excludedPropertyKeys: [key] });

    expect(result.columns).toEqual([]);
    expect(JSON.stringify(result)).not.toContain(PRIVATE);
  });

  it('removes the columns that expose vault paths', () => {
    const input = view(['file.path', 'file.folder'], {
      'Public/A.md': [text('Public/A.md'), text('Public')],
    });

    expect(filterBaseView(input, options).columns).toEqual([]);
  });

  it('does not group by an excluded property', () => {
    const input = view(['file.name'], { 'Public/A.md': [text('A')] });

    const result = filterBaseView(
      {
        ...input,
        groupProperty: 'note.secret',
        groups: [{ key: text(PRIVATE), rowPaths: ['Public/A.md'] }],
      },
      { publishedPaths, excludedPropertyKeys: ['secret'] }
    );

    expect(result.groups).toBeUndefined();
    expect(JSON.stringify(result)).not.toContain(PRIVATE);
  });
});
