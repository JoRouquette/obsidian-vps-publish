import { type ManifestPage, Slug } from '@core-domain';

import { resolveManifestLinkCandidate } from '../infra/links/manifest-link-resolver.util';

const page = (route: string): ManifestPage => ({
  id: route,
  title: route,
  route,
  slug: Slug.from(route.split('/').pop() ?? 'index'),
  publishedAt: new Date(0),
  relativePath: `${route.slice(1)}.md`,
});

describe('generated folder indexes', () => {
  const resolve = (
    target: string,
    pages: ManifestPage[],
    names?: Record<string, string>
  ): string | undefined =>
    resolveManifestLinkCandidate(target, pages, undefined, names).page?.route;

  it('are rebuilt when a page is added to the same list', () => {
    const pages = [page('/alpha/note')];
    expect(resolve('beta', pages)).toBeUndefined();

    pages.push(page('/beta/note'));

    expect(resolve('beta', pages)).toBe('/beta/index');
  });

  it('are rebuilt when the folder display names change', () => {
    const pages = [page('/alpha/note')];
    expect(resolve('Grimoire', pages)).toBeUndefined();

    expect(resolve('Grimoire', pages, { '/alpha': 'Grimoire' })).toBe('/alpha/index');
  });
});
