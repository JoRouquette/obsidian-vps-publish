import { type App, MarkdownRenderer, type Plugin, StringValue } from 'obsidian';

import { ObsidianBaseHost } from '../lib/bases/obsidian-base-host';

const text = (value: string) =>
  new (StringValue as unknown as new (value: string) => unknown)(value);

type Factory = (controller: unknown, containerEl: unknown) => Record<string, unknown>;

/**
 * Comme Obsidian : `config.get` ne rend que les options propres à la vue, jamais `groupBy`,
 * et une vue non groupée a un seul groupe sans clé.
 */
async function deliver(view: Record<string, unknown>, keys: Array<string | null>) {
  let factory: Factory | undefined;
  const host = new ObsidianBaseHost({} as App);
  host.register({
    registerBasesView: (_type: string, registration: { factory: Factory }) => {
      factory = registration.factory;
      return true;
    },
  } as unknown as Plugin);

  let exportId: unknown;
  jest.spyOn(MarkdownRenderer, 'render').mockImplementationOnce(async (_app, markdown) => {
    exportId = JSON.parse(markdown.split('\n')[1]).views[0].vpsExportId;
  });
  const rendering = host.renderView({ views: [view] }, 'pub/a.base');

  const entries = keys.map((_key, index) => ({
    file: { path: `pub/n${index}.md` },
    getValue: () => text(`n${index}`),
  }));
  const exportView = factory!({}, { setText: jest.fn() });
  exportView['config'] = {
    name: 'V',
    get: (key: string) => (key === 'vpsExportId' ? exportId : undefined),
    getOrder: () => ['file.name'],
    getDisplayName: () => 'name',
  };
  exportView['data'] = {
    data: entries,
    groupedData: keys.map((key, index) => ({
      hasKey: () => key !== null,
      key: key === null ? undefined : text(key),
      entries: [entries[index]],
    })),
  };
  (exportView as unknown as { onDataUpdated(): void }).onDataUpdated();

  const delivered = await rendering.delivery;
  rendering.dispose();
  return delivered;
}

describe('grouped views', () => {
  beforeAll(() => {
    Object.assign(globalThis, {
      activeDocument: { body: { createDiv: () => ({ remove: jest.fn() }) } },
    });
  });

  it('keeps the groups of a view that groups its rows', async () => {
    const view = await deliver({ groupBy: { property: 'genre', direction: 'ASC' } }, [
      'essai',
      null,
    ]);

    expect(view.groups).toEqual([
      { key: { kind: 'text', value: 'essai' }, rowPaths: ['pub/n0.md'] },
      { key: { kind: 'empty' }, rowPaths: ['pub/n1.md'] },
    ]);
  });

  it('has no groups when the view does not group', async () => {
    const view = await deliver({}, [null]);

    expect(view.groups).toBeUndefined();
  });
});
