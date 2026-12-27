import { baseEntryStatus } from '../lib/bases/base-list';
import { normalizeSettings } from '../lib/settings/normalize-settings';
import type { PluginSettings } from '../lib/settings/plugin-settings.type';

const tree = { roots: [{ id: 'r', segment: 'pub', vaultFolder: 'pub' }] } as never;

describe('baseEntryStatus', () => {
  const exists = (path: string) => path !== 'pub/gone.base';
  const bases = ['pub/a.base', 'pub/gone.base', 'private/b.base', 'pub/note.md', 'pub/a.base', ''];

  it.each([
    [0, 'ok'],
    [1, 'missing'],
    [2, 'outside'],
    [3, 'outside'],
    [4, 'duplicate'],
    [5, 'empty'],
  ])('entry %i is %s', (index, expected) => {
    expect(baseEntryStatus(bases, index, tree, exists)).toBe(expected);
  });
});

describe('normalizeSettings and bases', () => {
  const normalize = (bases: unknown) => {
    const settings = {
      vpsConfigs: [{ id: 'v', name: 'v', baseUrl: 'https://x', bases }],
    } as unknown as PluginSettings;
    normalizeSettings(settings);
    return settings.vpsConfigs[0].bases;
  };

  it('drops invalid entries and keeps the row being filled', () => {
    expect(normalize(['a.base', '', 3])).toEqual(['a.base', '']);
    expect(normalize('a.base')).toEqual([]);
  });

  it('leaves a configuration without bases untouched', () => {
    expect(normalize(undefined)).toBeUndefined();
  });
});
