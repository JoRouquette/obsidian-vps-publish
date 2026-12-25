import path from 'node:path';

import { type ManifestPage } from '@core-domain';

/** Where the HTML of a page is stored under the content root. */
export function resolvePageHtmlPath(contentRoot: string, route: string): string {
  const normalized = route.replace(/^\/+/, '').replace(/\/+$/, '');
  if (!normalized) return path.join(contentRoot, 'index.html');
  const segments = normalized.split('/');
  const file = segments.pop() ?? 'index';
  return path.join(contentRoot, ...segments, `${file}.html`);
}

/**
 * The root, folder and custom index pages are rewritten after the promotion to list the other
 * pages: their content changes without the page being part of the session.
 */
export function isIndexPage(page: ManifestPage): boolean {
  if (page.isCustomIndex) return true;
  const segments = page.route.split('/').filter(Boolean);
  return segments.length === 0 || segments[segments.length - 1] === 'index';
}
