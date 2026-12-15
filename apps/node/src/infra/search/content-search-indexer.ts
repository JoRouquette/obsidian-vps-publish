import { promises as fs } from 'node:fs';
import path from 'node:path';

import {
  type ContentSearchIndex,
  type ContentSearchIndexEntry,
  type LoggerPort,
  type Manifest,
  type ManifestPage,
} from '@core-domain';

/** A full build is forced when the last one is at least this old. */
const FULL_BUILD_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

export interface ContentSearchIndexBuildOptions {
  /**
   * Routes whose HTML was written since the previous index. When given, the entries of the other
   * pages are taken from the previous index instead of being extracted again. Without it, every
   * page is extracted.
   */
  changedRoutes?: ReadonlySet<string>;
  /** Current time, for the age of the last full build. */
  now?: Date;
}

interface ReusableIndex {
  entries: Map<string, ContentSearchIndexEntry>;
  fullBuiltAt: string;
}

export class ContentSearchIndexer {
  constructor(
    private readonly contentRoot: string,
    private readonly logger?: LoggerPort
  ) {}

  async build(
    manifest: Manifest,
    contentRevision?: string,
    options: ContentSearchIndexBuildOptions = {}
  ): Promise<void> {
    const now = options.now ?? new Date();
    const changedRoutes = options.changedRoutes;
    const reusable = changedRoutes ? await this.loadReusableIndex(now) : null;
    const entries: ContentSearchIndexEntry[] = [];
    let extracted = 0;

    for (const page of manifest.pages) {
      const title = page.title ?? String(page.slug ?? page.route);
      const previous =
        reusable && changedRoutes && !changedRoutes.has(page.route) && !this.isIndexPage(page)
          ? reusable.entries.get(page.route)
          : undefined;
      if (previous) {
        entries.push({ route: page.route, title, sentences: previous.sentences });
        continue;
      }

      const filePath = this.resolveHtmlPath(page.route);
      try {
        const html = await fs.readFile(filePath, 'utf8');
        const sentences = this.splitSentences(this.extractText(html));
        entries.push({ route: page.route, title, sentences });
        extracted++;
      } catch (error) {
        this.logger?.warn?.('Failed to index page content', { route: page.route, filePath, error });
      }
    }

    const index: ContentSearchIndex = {
      sessionId: manifest.sessionId,
      contentRevision,
      builtAt: now.toISOString(),
      fullBuiltAt: reusable ? reusable.fullBuiltAt : now.toISOString(),
      entries,
    };

    const target = path.join(this.contentRoot, '_search-index.json');
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, JSON.stringify(index), 'utf8');
    this.logger?.debug?.('Content search index built', {
      target,
      entries: entries.length,
      extracted,
      incremental: reusable !== null,
      sessionId: manifest.sessionId,
    });
  }

  /**
   * The entries of the previous index, or null when the build must extract every page: no index,
   * unreadable or malformed index, last full build missing, invalid or a week old.
   */
  private async loadReusableIndex(now: Date): Promise<ReusableIndex | null> {
    let previous: Partial<ContentSearchIndex>;
    try {
      const raw = await fs.readFile(path.join(this.contentRoot, '_search-index.json'), 'utf8');
      previous = JSON.parse(raw) as Partial<ContentSearchIndex>;
    } catch {
      return null;
    }
    if (!previous || !Array.isArray(previous.entries) || typeof previous.fullBuiltAt !== 'string') {
      return null;
    }
    const age = now.getTime() - new Date(previous.fullBuiltAt).getTime();
    if (!Number.isFinite(age) || age < 0 || age >= FULL_BUILD_MAX_AGE_MS) {
      return null;
    }

    const entries = new Map<string, ContentSearchIndexEntry>();
    for (const entry of previous.entries) {
      if (entry && typeof entry.route === 'string' && Array.isArray(entry.sentences)) {
        entries.set(entry.route, entry);
      }
    }
    return { entries, fullBuiltAt: previous.fullBuiltAt };
  }

  /**
   * The root, folder and custom index pages are rewritten after the promotion to list the other
   * pages: their content changes without the page being part of the session.
   */
  private isIndexPage(page: ManifestPage): boolean {
    if (page.isCustomIndex) return true;
    const segments = page.route.split('/').filter(Boolean);
    return segments.length === 0 || segments[segments.length - 1] === 'index';
  }
  private resolveHtmlPath(route: string): string {
    const normalized = route.replace(/^\/+/, '').replace(/\/+$/, '');
    if (!normalized) return path.join(this.contentRoot, 'index.html');
    const segments = normalized.split('/');
    const file = segments.pop() ?? 'index';
    return path.join(this.contentRoot, ...segments, `${file}.html`);
  }

  private extractText(html: string): string {
    const withoutScripts = html
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ');
    const withoutTags = withoutScripts.replace(/<[^>]+>/g, ' ');
    const decoded = withoutTags
      .replace(/&nbsp;/gi, ' ')
      .replace(/&amp;/gi, '&')
      .replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>')
      .replace(/&quot;/gi, '"')
      .replace(/&#39;/gi, "'");
    return decoded.replace(/\s+/g, ' ').trim();
  }

  private splitSentences(text: string): string[] {
    if (!text) return [];
    return text
      .split(/(?<=[.!?])\s+|\n+/g)
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
  }
}
