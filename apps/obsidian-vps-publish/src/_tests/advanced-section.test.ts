type ToggleRecord = {
  name: string;
  value?: boolean;
  change?: (checked: boolean) => void;
};

const toggles: ToggleRecord[] = [];

jest.mock('obsidian', () => {
  const chain = (): unknown => {
    const proxy: unknown = new Proxy(
      {},
      { get: (_target, key) => (key === 'selectEl' ? {} : () => proxy) }
    );
    return proxy;
  };

  class Setting {
    private name = '';

    setName(name: string): this {
      this.name = name;
      return this;
    }

    setDesc(): this {
      return this;
    }

    setClass(): this {
      return this;
    }

    addDropdown(build: (dropdown: unknown) => void): this {
      build(chain());
      return this;
    }

    addButton(build: (button: unknown) => void): this {
      build(chain());
      return this;
    }

    addToggle(build: (toggle: unknown) => void): this {
      const record: ToggleRecord = { name: this.name };
      const toggle = {
        setValue(value: boolean) {
          record.value = value;
          return toggle;
        },
        onChange(change: (checked: boolean) => void) {
          record.change = change;
          return toggle;
        },
      };
      build(toggle);
      toggles.push(record);
      return this;
    }
  }

  return { Modal: class {}, Notice: class {}, Setting };
});

import { LogLevel } from '@core-domain/ports/logger-port';

import { en } from '../i18n/locales';
import type { SettingsViewContext } from '../lib/settings/context';
import { renderAdvancedContent } from '../lib/settings/sections/advanced-section';

function render(enabled?: boolean) {
  toggles.length = 0;
  const element = { createDiv: () => element, createEl: () => element, empty: () => undefined };
  const settings = {
    logLevel: LogLevel.warn,
    calloutStylePaths: [],
    vpsConfigs: [],
    enableBackgroundThrottleDebug: enabled,
  };
  const save = jest.fn(async () => undefined);
  const ctx = {
    t: en,
    settings,
    logger: { debug: jest.fn(), error: jest.fn() },
    app: { vault: { configDir: '.obsidian', adapter: { list: async () => ({ files: [] }) } } },
    save,
  } as unknown as SettingsViewContext;

  renderAdvancedContent(element as unknown as HTMLElement, ctx);

  const toggle = toggles.find((item) => item.name === en.settings.advanced.throttleMonitorLabel);
  return { toggle, settings, save };
}

describe('background throttle monitoring toggle', () => {
  it('is off for a vault that never set it', () => {
    expect(render().toggle?.value).toBe(false);
  });

  it('shows the stored value', () => {
    expect(render(true).toggle?.value).toBe(true);
  });

  it('saves the new value', () => {
    const { toggle, settings, save } = render();

    toggle?.change?.(true);

    expect(settings.enableBackgroundThrottleDebug).toBe(true);
    expect(save).toHaveBeenCalledTimes(1);
  });
});
