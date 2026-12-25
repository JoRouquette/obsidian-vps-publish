import { promises as fs } from 'node:fs';
import path from 'node:path';

import { type ContentBacklinks, type LoggerPort, type Manifest } from '@core-domain';

import { writeFileAtomic } from '../utils/atomic-write.util';
import { isIndexPage, resolvePageHtmlPath } from './page-html.util';

export const BACKLINKS_FILE = '_backlinks.json';

/** Internal links of the rendered HTML: the validation pass has already made them canonical. */
// Quoted values are skipped whole: a heading such as `A -> B` puts a raw `>` in an attribute.
const INTERNAL_HREF = /<a\b(?:[^>"']|"[^"]*"|'[^']*')*?\shref="(\/[^"#?]*)/gi;

/** The page lists generated around a custom index are navigation, not references. */
const GENERATED_LINK = /<a class="index-link"(?:[^>"']|"[^"]*"|'[^']*')*>/g;

// Pages read at once.
const READ_BATCH = 16;

/**
 * Writes, for every published page, the pages that link to it. It reads every page on each build:
 * a removed or renamed page changes the lists of pages the session did not touch.
 */
export class BacklinksIndexer {
  constructor(
    private readonly contentRoot: string,
    private readonly logger?: LoggerPort
  ) {}

  /**
   * Returns the number of pages that could not be read, so their links are missing. A limit of 0
   * disables the feature and removes the file of a previous publication.
   */
  async build(manifest: Manifest, maxPerPage: number, contentRevision?: string): Promise<number> {
    const target = path.join(this.contentRoot, BACKLINKS_FILE);
    if (maxPerPage <= 0) {
      await fs.rm(target, { force: true });
      return 0;
    }

    const routes = new Set(manifest.pages.map((page) => page.route));
    const sources = new Map<string, Set<string>>();

    // Index pages list every page of their folder: that is navigation, not a reference.
    const linkingPages = manifest.pages.filter((page) => !isIndexPage(page) || page.isCustomIndex);
    let unread = 0;
    const read = async (route: string): Promise<[string, string]> => {
      try {
        return [route, await fs.readFile(resolvePageHtmlPath(this.contentRoot, route), 'utf8')];
      } catch (error) {
        unread += 1;
        this.logger?.warn?.('Failed to read page links', { route, error });
        return [route, ''];
      }
    };

    for (let start = 0; start < linkingPages.length; start += READ_BATCH) {
      const batch = linkingPages.slice(start, start + READ_BATCH);
      for (const [source, html] of await Promise.all(batch.map((page) => read(page.route)))) {
        for (const [, href] of html.replace(GENERATED_LINK, '').matchAll(INTERNAL_HREF)) {
          const route = this.toRoute(href);
          if (route === source || !routes.has(route)) continue;
          const linking = sources.get(route) ?? new Set<string>();
          sources.set(route, linking.add(source));
        }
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
    return unread;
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
