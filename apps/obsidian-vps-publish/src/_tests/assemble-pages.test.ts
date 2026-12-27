import type { PublishableNote } from '@core-domain/entities/publishable-note';

import { assemblePages } from '../lib/bases/assemble-pages';

const page = (vaultPath: string) => ({ vaultPath }) as PublishableNote;
const failure = { basePath: 'pub/x.base', reason: 'read' as const };

describe('assemblePages (decides what the server removes)', () => {
  it('lists an unchanged base with the notes, so the server keeps its page', () => {
    const result = assemblePages([page('pub/a.md')], { pages: [page('pub/l.base')], failures: [] });

    expect(result.vaultPaths).toEqual(['pub/a.md', 'pub/l.base']);
    expect(result.nothingToPublish).toBe(false);
  });

  it('leaves a failed base out, and still publishes to remove its page', () => {
    const result = assemblePages([], { pages: [], failures: [failure] });

    expect(result.vaultPaths).toEqual([]);
    expect(result.nothingToPublish).toBe(false);
  });

  it('stops when there is nothing to send and nothing to remove', () => {
    expect(assemblePages([], { pages: [], failures: [] }).nothingToPublish).toBe(true);
  });
});
