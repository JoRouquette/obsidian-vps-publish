import { type App, type Plugin, requireApiVersion } from 'obsidian';

import { areBasesShown, areBasesSupported, basePathsToPublish } from '../lib/bases/bases-support';
import { ObsidianBaseHost } from '../lib/bases/obsidian-base-host';

const versionCheck = requireApiVersion as jest.Mock;

describe.each([
  ['1.16.2 or later', true],
  ['older than 1.16.2', false],
])('Obsidian %s', (_label, recent) => {
  beforeEach(() => versionCheck.mockReturnValue(recent));
  afterAll(() => versionCheck.mockReturnValue(true));

  it('decides whether bases can be published', () => {
    expect(areBasesSupported()).toBe(recent);
    expect(versionCheck).toHaveBeenCalledWith('1.16.2');
  });

  it('shows the list only when bases are turned on and can be published', () => {
    expect(areBasesShown({ enableBases: true })).toBe(recent);
    expect(areBasesShown({ enableBases: false })).toBe(false);
    expect(areBasesShown({})).toBe(false);
  });

  it('sends the listed bases only when they are turned on, so that the rest is reported', () => {
    const vps = { bases: ['pub/a.base'] };

    expect(basePathsToPublish({ enableBases: true }, vps)).toEqual(['pub/a.base']);
    expect(basePathsToPublish({ enableBases: false }, vps)).toEqual([]);
    expect(basePathsToPublish({}, vps)).toEqual([]);
  });

  it('registers the export view only when they can', () => {
    const registerBasesView = jest.fn(() => true);
    const host = new ObsidianBaseHost({} as App);

    host.register({ registerBasesView } as unknown as Plugin);

    expect(registerBasesView).toHaveBeenCalledTimes(recent ? 1 : 0);
    expect(host.isViewRegistered()).toBe(recent);
    expect(host.versionStatus()).toBe(recent ? 'tested' : 'too-old');
  });
});
