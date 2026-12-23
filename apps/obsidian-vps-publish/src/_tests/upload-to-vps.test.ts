import type { App, PluginManifest } from 'obsidian';

jest.mock('obsidian', () => {
  class Plugin {
    constructor(
      public app: unknown,
      public manifest: unknown
    ) {}
    loadData() {
      return Promise.resolve({});
    }
    saveData() {
      return Promise.resolve();
    }
  }
  class Notice {}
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

type VpsUnderTest = { id: string; name: string; apiKey: string };

type PluginUnderTest = {
  settings: { vpsConfigs: VpsUnderTest[] };
  logger: { warn: (...args: unknown[]) => void };
  saveData(data: unknown): Promise<void>;
  saveSettings(): Promise<void>;
  uploadToVps(vps: VpsUnderTest): Promise<void>;
  publishToSiteAsync(options?: unknown, target?: VpsUnderTest): Promise<void>;
};

const vps = (id: string): VpsUnderTest => ({ id, name: id, apiKey: '' });

async function createPlugin(): Promise<PluginUnderTest> {
  const { default: ObsidianVpsPublishPlugin } = await import('../main');
  const app = {} as App;
  const manifest = { id: 'vps-publish', version: '1.0.0' } as PluginManifest;
  const plugin = new ObsidianVpsPublishPlugin(app, manifest) as unknown as PluginUnderTest;
  plugin.settings = { vpsConfigs: [vps('first'), vps('second')] };
  return plugin;
}

describe('uploadToVps', () => {
  it('keeps every VPS when settings are saved during a publication', async () => {
    const plugin = await createPlugin();
    const saveData = jest.spyOn(plugin, 'saveData');
    jest.spyOn(plugin, 'publishToSiteAsync').mockImplementation(() => plugin.saveSettings());

    await plugin.uploadToVps(plugin.settings.vpsConfigs[1]);

    const persisted = saveData.mock.calls[0][0] as { vpsConfigs: VpsUnderTest[] };
    expect(persisted.vpsConfigs.map((entry) => entry.id)).toEqual(['first', 'second']);
  });

  it('publishes to the chosen VPS', async () => {
    const plugin = await createPlugin();
    const publish = jest.spyOn(plugin, 'publishToSiteAsync').mockResolvedValue();
    const chosen = plugin.settings.vpsConfigs[1];

    await plugin.uploadToVps(chosen);

    expect(publish).toHaveBeenCalledWith(expect.anything(), chosen);
  });

  it('reads the configuration of the VPS it is given', async () => {
    const plugin = await createPlugin();
    const warn = jest.fn();
    plugin.logger = { warn };

    await plugin.publishToSiteAsync(undefined, plugin.settings.vpsConfigs[1]);

    expect(warn).toHaveBeenCalledWith(expect.any(String), { vpsId: 'second' });
  });
});
