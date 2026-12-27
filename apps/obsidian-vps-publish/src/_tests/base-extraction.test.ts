import type { BaseView } from '@core-domain/entities/base-view';

import {
  type BaseExtractionHost,
  type BaseViewRendering,
  extractBaseView,
} from '../lib/bases/extract-base-view';

const view: BaseView = { name: 'V', columns: [], rows: [] };

function fakeHost(overrides: Partial<BaseExtractionHost> = {}) {
  const listeners = new Set<() => void>();
  const renderView = jest.fn<BaseViewRendering, []>(() => ({
    delivery: Promise.resolve(view),
    dispose: jest.fn(),
  }));
  const host = {
    versionStatus: () => 'tested' as const,
    isViewRegistered: () => true,
    uncachedMarkdownCount: () => 0,
    onVaultChange: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    renderView,
    ...overrides,
  };
  return { host, renderView, change: () => listeners.forEach((listener) => listener()), listeners };
}

const options = { timeoutMs: 2_000, maxAttempts: 3, pollMs: 5 };
const extract = (host: BaseExtractionHost, cancellation?: { throwIfCancelled(): void }) =>
  extractBaseView(host, {}, 'a.base', { ...options, cancellation: cancellation as never });

describe('extractBaseView', () => {
  it('returns the first delivery and releases the listeners', async () => {
    const { host, listeners } = fakeHost();

    await expect(extract(host)).resolves.toEqual({ ok: true, view });
    expect(listeners.size).toBe(0);
  });

  it.each<[string, Partial<BaseExtractionHost>]>([
    ['bases-disabled', { isViewRegistered: () => false }],
    ['version', { versionStatus: () => 'too-old' }],
    ['cache-incomplete', { uncachedMarkdownCount: () => 1 }],
    // Sous la version minimale la vue n'est pas enregistrée non plus.
    ['version', { versionStatus: () => 'too-old', isViewRegistered: () => false }],
  ])('fails with %s without rendering', async (reason, overrides) => {
    const { host } = fakeHost(overrides);

    await expect(extract(host)).resolves.toEqual({ ok: false, reason });
    expect(host.renderView).not.toHaveBeenCalled();
  });

  it('waits for the metadata cache', async () => {
    let uncached = 3;
    const { host } = fakeHost({ uncachedMarkdownCount: () => uncached-- });

    await expect(extract(host)).resolves.toMatchObject({ ok: true });
  });

  it('starts again when the vault changes during the extraction', async () => {
    let calls = 0;
    const fake = fakeHost();
    fake.renderView.mockImplementation(() => {
      if (++calls === 1) fake.change();
      return { delivery: Promise.resolve(view), dispose: jest.fn() };
    });

    await expect(extract(fake.host)).resolves.toMatchObject({ ok: true });
    expect(calls).toBe(2);
  });

  it('fails when the vault keeps changing', async () => {
    const fake = fakeHost();
    fake.renderView.mockImplementation(() => {
      fake.change();
      return { delivery: Promise.resolve(view), dispose: jest.fn() };
    });

    await expect(extract(fake.host)).resolves.toEqual({ ok: false, reason: 'vault-moving' });
    expect(fake.host.renderView).toHaveBeenCalledTimes(3);
  });

  it('times out when nothing is delivered and disposes of the view', async () => {
    const dispose = jest.fn();
    const { host } = fakeHost({
      renderView: jest.fn(() => ({ delivery: new Promise<BaseView>(() => {}), dispose })),
    });

    await expect(
      extractBaseView(host, {}, 'a.base', { ...options, timeoutMs: 60 })
    ).resolves.toEqual({
      ok: false,
      reason: 'timeout',
    });
    expect(dispose).toHaveBeenCalled();
  });

  it('reports a view that cannot be read, without its message', async () => {
    const { host } = fakeHost({
      renderView: jest.fn(() => ({
        delivery: Promise.reject(new Error('secret value')),
        dispose: jest.fn(),
      })),
    });

    await expect(extract(host)).resolves.toEqual({ ok: false, reason: 'read' });
  });

  it('stops on cancellation', async () => {
    const dispose = jest.fn();
    const { host } = fakeHost({
      renderView: jest.fn(() => ({ delivery: new Promise<BaseView>(() => {}), dispose })),
    });
    let polls = 0;
    const cancellation = {
      throwIfCancelled: () => {
        if (++polls > 2) throw new Error('cancelled');
      },
    };

    await expect(extract(host, cancellation)).rejects.toThrow('cancelled');
    expect(dispose).toHaveBeenCalled();
  });
});
