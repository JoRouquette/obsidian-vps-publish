import type { App, PluginManifest } from 'obsidian';

const mockNotices: string[] = [];

jest.mock('obsidian', () => {
  class Plugin {
    constructor(
      public app: unknown,
      public manifest: unknown
    ) {}
  }
  class Notice {
    constructor(message: string) {
      mockNotices.push(message);
    }
  }
  const overrides: Record<string, unknown> = { Plugin, Notice };
  const actual: Record<string, unknown> = jest.requireActual('obsidian');
  // Other classes imported by main.ts extend obsidian classes (SuggestModal...):
  // every class missing from the mock becomes an empty class.
  return new Proxy(
    { ...actual, ...overrides },
    {
      get: (target: Record<string, unknown>, name: string) =>
        name in target || name === '__esModule' ? target[name] : class {},
    }
  );
});

jest.mock('../lib/setting-tab.view', () => ({ ObsidianVpsPublishSettingTab: class {} }));

type PluginUnderTest = {
  settings: { locale: 'en'; vpsConfigs: Array<{ id: string }> };
  logger: { warn: (...args: unknown[]) => void };
  currentPublishAbortController: AbortController | null;
  publishToSiteAsync(): Promise<void>;
  runPublication(signal: AbortSignal): Promise<void>;
};

async function createPlugin(): Promise<PluginUnderTest> {
  const { default: ObsidianVpsPublishPlugin } = await import('../main');
  const app = {} as App;
  const manifest = { id: 'vps-publish', version: '1.0.0' } as PluginManifest;
  const plugin = new ObsidianVpsPublishPlugin(app, manifest) as unknown as PluginUnderTest;
  // No route tree: a publication that is let through stops at once with a warning
  plugin.settings = { locale: 'en', vpsConfigs: [{ id: 'first' }] };
  plugin.logger = { warn: jest.fn() };
  return plugin;
}

describe('one publication at a time', () => {
  beforeEach(() => {
    mockNotices.length = 0;
  });

  it('refuses a publication while another one is running', async () => {
    const plugin = await createPlugin();
    const running = new AbortController();
    plugin.currentPublishAbortController = running;

    await plugin.publishToSiteAsync();

    expect(mockNotices).toEqual(['A publication is already running.']);
    expect(plugin.logger.warn).not.toHaveBeenCalled();
    expect(plugin.currentPublishAbortController).toBe(running);
  });

  it('keeps the running publication cancellable after a second attempt', async () => {
    const plugin = await createPlugin();
    let finish: () => void = () => undefined;
    const run = jest
      .spyOn(plugin, 'runPublication')
      .mockImplementation(() => new Promise<void>((resolve) => (finish = resolve)));

    const first = plugin.publishToSiteAsync();
    await plugin.publishToSiteAsync();

    expect(run).toHaveBeenCalledTimes(1);
    expect(plugin.currentPublishAbortController?.signal).toBe(run.mock.calls[0][0]);
    finish();
    await first;
    expect(plugin.currentPublishAbortController).toBeNull();
  });

  it('accepts a new publication after a failed one', async () => {
    const plugin = await createPlugin();
    const run = jest
      .spyOn(plugin, 'runPublication')
      .mockRejectedValueOnce(new Error('setup failed'))
      .mockResolvedValueOnce();

    await expect(plugin.publishToSiteAsync()).rejects.toThrow('setup failed');
    await plugin.publishToSiteAsync();

    expect(run).toHaveBeenCalledTimes(2);
  });
});
