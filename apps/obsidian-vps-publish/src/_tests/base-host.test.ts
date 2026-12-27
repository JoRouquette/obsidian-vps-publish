import { type App, StringValue } from 'obsidian';

import { ObsidianBaseHost, readBaseView } from '../lib/bases/obsidian-base-host';

const file = (path: string) => ({ path, basename: path.split('/').pop()!.replace('.md', '') });

describe('createLinkResolver', () => {
  const getFirstLinkpathDest = jest.fn((target: string) =>
    target === 'Absente' ? null : file(`pub/${target}.md`)
  );
  const app = {
    metadataCache: { getFirstLinkpathDest },
    vault: { getMarkdownFiles: () => [file('pub/Note.md'), file('other/note.md')] },
  } as unknown as App;
  const resolve = new ObsidianBaseHost(app).createLinkResolver();

  it('flags a name shared by two files, whatever its case (FR-018)', () => {
    expect(resolve('Note', 'pub/a.md')).toEqual({ path: 'pub/Note.md', ambiguous: true });
    expect(getFirstLinkpathDest).toHaveBeenCalledWith('Note', 'pub/a.md');
  });

  it('does not flag a target written with its folder, nor invent a path', () => {
    expect(resolve('pub/Note', 'pub/a.md').ambiguous).toBe(false);
    expect(resolve('Absente', 'pub/a.md').path).toBeUndefined();
  });
});

describe('readBaseView', () => {
  it('turns file.name into a link to the file of the row', () => {
    const value = new (StringValue as unknown as new () => { toString(): string })();
    value.toString = () => 'Note';

    const view = readBaseView(
      {
        config: { name: 'V', getOrder: () => [], getDisplayName: () => 'name' },
        data: { data: [{ file: file('pub/Note.md'), getValue: () => value }] },
      } as never,
      false
    );

    expect(view.rows[0].cells).toEqual([
      { kind: 'link', target: 'pub/Note.md', alias: 'Note', exactPath: true },
    ]);
  });
});
