import { promises as fs } from 'node:fs';
import path from 'node:path';

import { type ContentBacklinks, type LoggerPort, type Manifest } from '@core-domain';

import { writeFileAtomic } from '../utils/atomic-write.util';
import { isIndexPage, resolvePageHtmlPath } from './page-html.util';

export const BACKLINKS_FILE = '_backlinks.json';

/** Internal links of the rendered HTML: the validation pass has already made them canonical. */
const INTERNAL_HREF = /<a\b[^>]*?\shref="(\/[^"#?]*)/gi;

/** The page lists generated around a custom index are navigation, not references. */
const GENERATED_LINK = /<a class="index-link"[^>]*>/g;

/**
 * Writes, for every published page, the pages that link to it. It reads every page on each build:
 * a removed or renamed page changes the lists of pages the session did not touch.
 */
export class BacklinksIndexer {
  constructor(
    private readonly contentRoot: string,
    private readonly logger?: LoggerPort
  ) {}

  /** A limit of 0 disables the feature and removes the file of a previous publication. */
  async build(manifest: Manifest, maxPerPage: number, contentRevision?: string): Promise<void> {
    const target = path.join(this.contentRoot, BACKLINKS_FILE);
    if (maxPerPage <= 0) {
      await fs.rm(target, { force: true });
      return;
    }

    const routes = new Set(manifest.pages.map((page) => page.route));
    const sources = new Map<string, Set<string>>();

    for (const page of manifest.pages) {
      // Index pages list every page of their folder: that is navigation, not a reference.
      if (isIndexPage(page) && !page.isCustomIndex) continue;

      let html: string;
      try {
        html = await fs.readFile(resolvePageHtmlPath(this.contentRoot, page.route), 'utf8');
      } catch (error) {
        this.logger?.warn?.('Failed to read page links', { route: page.route, error });
        continue;
      }

      for (const [, href] of html.replace(GENERATED_LINK, '').matchAll(INTERNAL_HREF)) {
        const route = this.toRoute(href);
        if (route === page.route || !routes.has(route)) continue;
        const linking = sources.get(route) ?? new Set<string>();
        sources.set(route, linking.add(page.route));
      }
    }

    const pages: ContentBacklinks['pages'] = {};
    for (const route of [...sources.keys()].sort()) {
      const linking = [...(sources.get(route) ?? [])].sort();
      pages[route] =
        linking.length > maxPerPage
          ? { backlinks: linking.slice(0, maxPerPage), truncated: true }
          : { backlinks: linking };
    }

    const index: ContentBacklinks = { contentRevision, pages };
    await writeFileAtomic(target, JSON.stringify(index));
  }

  private toRoute(href: string): string {
    const raw = href.replace(/&amp;/g, '&');
    let decoded = raw;
    try {
      decoded = decodeURI(raw);
    } catch {
      // A malformed escape stays as written and simply matches no route.
    }
    return decoded.length > 1 ? decoded.replace(/\/+$/, '') : decoded;
  }
}
