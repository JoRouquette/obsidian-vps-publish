import type { ManifestPage } from '@core-domain';
import * as cheerio from 'cheerio';

import { resolveManifestLinkCandidate } from '../links/manifest-link-resolver.util';

export interface StaleLinkSelectionInput {
  /** Pages rendered by the session. */
  stagedPages: readonly ManifestPage[];
  /** Every page of the published manifest, before the promotion. */
  productionPages: readonly ManifestPage[];
  /** Published pages that the session keeps without rendering them again. */
  keptProductionPages: readonly ManifestPage[];
  /** Pages that a link can resolve to once the session is promoted. */
  linkTargetPages: ManifestPage[];
  /** HTML of a published page, or undefined when it cannot be read. */
  readHtml: (page: ManifestPage) => Promise<string | undefined>;
  folderDisplayNames?: Record<string, string>;
}

const READ_CONCURRENCY = 8;

const normalizeRoute = (route: string): string => route.replace(/\/+$/, '') || '/';

const identityOf = (page: ManifestPage): string => page.vaultPath ?? page.id;

/** What decides how a link resolves to a page: its names and its route. */
const resolutionKeyOf = (page: ManifestPage): string =>
  JSON.stringify([
    page.title,
    normalizeRoute(page.route),
    page.slug?.value ?? page.slug,
    [...(page.aliases ?? [])].sort(),
  ]);

function safeDecode(value: string): string {
  try {
    return decodeURI(value);
  } catch {
    return value;
  }
}

/**
 * A page that the session does not render keeps the HTML of its last rendering, validated against
 * the pages that existed then. A link that pointed to a page now deleted or moved stays dead, and an
 * unavailable link whose target has just been created or renamed stays unavailable. This selects
 * those pages, so that the link validation of the session runs on them too.
 *
 * Nothing is read when the session neither removes a route nor adds or renames a page.
 */
export async function selectSkippedPagesWithStaleLinks(
  input: StaleLinkSelectionInput
): Promise<ManifestPage[]> {
  const finalRoutes = new Set(
    [...input.stagedPages, ...input.keptProductionPages].map((page) => normalizeRoute(page.route))
  );
  const removedRoutes = new Set(
    input.productionPages
      .map((page) => normalizeRoute(page.route))
      .filter((route) => !finalRoutes.has(route))
  );

  const productionByIdentity = new Map(input.productionPages.map((p) => [identityOf(p), p]));
  const gainsATarget = input.stagedPages.some((page) => {
    const before = productionByIdentity.get(identityOf(page));
    return !before || resolutionKeyOf(before) !== resolutionKeyOf(page);
  });

  if (removedRoutes.size === 0 && !gainsATarget) {
    return [];
  }

  const candidates = [...input.keptProductionPages];
  const flags: boolean[] = new Array<boolean>(candidates.length).fill(false);
  let next = 0;
  const worker = async (): Promise<void> => {
    while (next < candidates.length) {
      const index = next++;
      const page = candidates[index];
      const html = await input.readHtml(page);
      if (html && hasStaleLink(html, page, input, removedRoutes, gainsATarget)) {
        flags[index] = true;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(READ_CONCURRENCY, candidates.length) }, worker));
  return candidates.filter((_, index) => flags[index]);
}

function hasStaleLink(
  html: string,
  page: ManifestPage,
  input: StaleLinkSelectionInput,
  removedRoutes: ReadonlySet<string>,
  gainsATarget: boolean
): boolean {
  const mayLinkToRemoved =
    removedRoutes.size > 0 &&
    [...removedRoutes].some((route) => html.includes(route) || html.includes(encodeURI(route)));
  const mayBeUnavailable = gainsATarget && html.includes('wikilink-unresolved');
  if (!mayLinkToRemoved && !mayBeUnavailable) {
    return false;
  }

  const $ = cheerio.load(html);

  if (mayLinkToRemoved) {
    for (const anchor of $('a[href]').toArray()) {
      const href = $(anchor).attr('href') ?? '';
      const route = normalizeRoute(safeDecode(href.split(/[?#]/)[0]));
      if (removedRoutes.has(route)) {
        return true;
      }
    }
  }

  if (mayBeUnavailable) {
    for (const element of $('.wikilink-unresolved, .fm-wikilink-unresolved').toArray()) {
      const target = $(element).attr('data-wikilink');
      if (!target) {
        continue;
      }
      const resolved = resolveManifestLinkCandidate(
        target,
        input.linkTargetPages,
        page.route,
        input.folderDisplayNames
      );
      if (resolved.page) {
        return true;
      }
    }
  }

  return false;
}
