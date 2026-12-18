import type { ManifestPage } from '@core-domain';
import { describe, expect, it, jest } from '@jest/globals';

import { selectSkippedPagesWithStaleLinks } from '../infra/sessions/select-stale-link-pages.util';

function page(partial: Partial<ManifestPage> & { route: string; title: string }): ManifestPage {
  return {
    id: partial.id ?? partial.vaultPath ?? partial.route,
    slug: { value: partial.route.split('/').pop() ?? '' } as ManifestPage['slug'],
    publishedAt: new Date(0),
    vaultPath: partial.route.replace(/^\//, '') + '.md',
    ...partial,
  };
}

const unresolvedSpan = (target: string) =>
  `<p><span class="wikilink wikilink-unresolved" data-wikilink="${target}">${target}</span></p>`;
const link = (href: string) => `<p><a class="wikilink" href="${href}">lien</a></p>`;

describe('selectSkippedPagesWithStaleLinks', () => {
  const a = page({ route: '/notes/a', title: 'A' });
  const b = page({ route: '/notes/b', title: 'B' });

  function run(args: {
    staged: ManifestPage[];
    production: ManifestPage[];
    kept: ManifestPage[];
    html: Record<string, string>;
  }) {
    const readHtml = jest.fn(async (target: ManifestPage) => args.html[target.route]);
    return {
      readHtml,
      result: selectSkippedPagesWithStaleLinks({
        stagedPages: args.staged,
        productionPages: args.production,
        keptProductionPages: args.kept,
        linkTargetPages: [...args.staged, ...args.kept],
        readHtml,
      }),
    };
  }

  it('selects a skipped page whose unavailable link now has a target (page created)', async () => {
    const c = page({ route: '/notes/c', title: 'C' });
    const { result } = run({
      staged: [c],
      production: [a, b],
      kept: [a, b],
      html: { '/notes/a': unresolvedSpan('C'), '/notes/b': '<p>Sans lien</p>' },
    });

    expect((await result).map((p) => p.route)).toEqual(['/notes/a']);
  });

  it('keeps a skipped page whose unavailable link still has no target', async () => {
    const c = page({ route: '/notes/c', title: 'C' });
    const { result } = run({
      staged: [c],
      production: [a, b],
      kept: [a, b],
      html: { '/notes/a': unresolvedSpan('Inconnue'), '/notes/b': '<p>Sans lien</p>' },
    });

    expect(await result).toEqual([]);
  });

  it('selects a skipped page that links to a deleted page', async () => {
    const { result } = run({
      staged: [],
      production: [a, b],
      kept: [a],
      html: { '/notes/a': link('/notes/b#section') },
    });

    expect((await result).map((p) => p.route)).toEqual(['/notes/a']);
  });

  it('selects a skipped page that links to the old route of a moved page', async () => {
    const moved = page({ route: '/archive/b', title: 'B', vaultPath: b.vaultPath });
    const { result } = run({
      staged: [moved],
      production: [a, b],
      kept: [a],
      html: { '/notes/a': link('/notes/b') },
    });

    expect((await result).map((p) => p.route)).toEqual(['/notes/a']);
  });

  it('selects a skipped page whose unavailable link resolves through a new alias', async () => {
    const renamed = page({ ...b, aliases: ['Beta'] });
    const { result } = run({
      staged: [renamed],
      production: [a, b],
      kept: [a],
      html: { '/notes/a': unresolvedSpan('Beta') },
    });

    expect((await result).map((p) => p.route)).toEqual(['/notes/a']);
  });

  it('does not read any page when no page was created, removed or renamed', async () => {
    const updated = page({ ...b });
    const { result, readHtml } = run({
      staged: [updated],
      production: [a, b],
      kept: [a],
      html: { '/notes/a': unresolvedSpan('C') + link('/notes/b') },
    });

    expect(await result).toEqual([]);
    expect(readHtml).not.toHaveBeenCalled();
  });

  it('ignores a skipped page whose HTML cannot be read', async () => {
    const c = page({ route: '/notes/c', title: 'C' });
    const { result } = run({ staged: [c], production: [a], kept: [a], html: {} });

    expect(await result).toEqual([]);
  });

  it('does not select a page that links to a route that is still published', async () => {
    const c = page({ route: '/notes/c', title: 'C' });
    const { result } = run({
      staged: [c],
      production: [a, b],
      kept: [a, b],
      html: { '/notes/a': link('/notes/b'), '/notes/b': '<p>Fin</p>' },
    });

    expect(await result).toEqual([]);
  });
});
