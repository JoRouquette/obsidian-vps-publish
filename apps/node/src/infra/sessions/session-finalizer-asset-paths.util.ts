import { promises as fs } from 'node:fs';
import path from 'node:path';

import { type LeafletBlock, type LoggerPort, type Manifest } from '@core-domain';
import { load } from 'cheerio';

import { writeFileAtomic } from '../utils/atomic-write.util';

async function findHtmlFiles(dir: string): Promise<string[]> {
  const htmlFiles: string[] = [];
  const entries = await fs.readdir(dir, { withFileTypes: true });

  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      htmlFiles.push(...(await findHtmlFiles(fullPath)));
    } else if (entry.name.endsWith('.html')) {
      htmlFiles.push(fullPath);
    }
  }

  return htmlFiles;
}

/** `src`, `href` and their `data-` forms, with a quoted value. */
const URL_ATTRIBUTE = /((?:src|href)\s*=\s*)("[^"]*"|'[^']*')/gi;

function decodeUrlPart(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/**
 * The new path of an asset, or undefined when no rename names this file. A path that already is a
 * renamed one stays, unless it is also the former name of another file.
 */
function renamedPath(assetPath: string, mappings: Record<string, string>): string | undefined {
  const entries = Object.entries(mappings);
  const wanted = assetPath.toLowerCase();

  // The exact name comes first: files can trade their names, or change only its case.
  const exact =
    entries.find(([original]) => original === assetPath) ??
    entries.find(([original]) => original.toLowerCase() === wanted);
  if (exact) return exact[1];
  if (entries.some(([, renamed]) => renamed.toLowerCase() === wanted)) return undefined;

  // A key with a folder names its file precisely enough to be found under a longer path.
  const nested = entries.find(
    ([original]) => original.includes('/') && wanted.endsWith(`/${original.toLowerCase()}`)
  );
  if (nested) return assetPath.slice(0, -nested[0].length) + nested[1];

  // A bare name, as a wikilink writes it, names the file wherever it is in the vault.
  if (assetPath.includes('/')) return undefined;
  const bare = entries.find(([original]) => path.posix.basename(original).toLowerCase() === wanted);
  return bare ? path.posix.basename(bare[1]) : undefined;
}

export function replaceAssetPath(assetPath: string, mappings: Record<string, string>): string {
  if (assetPath.startsWith('http://') || assetPath.startsWith('https://')) {
    return assetPath;
  }

  const rewrite = (value: string, suffix: string): string | undefined => {
    const decoded = decodeUrlPart(value);
    const prefix = /^(?:.*?\/assets\/|\/)?/i.exec(decoded)?.[0] ?? '';
    const renamed = renamedPath(decoded.slice(prefix.length), mappings);
    if (renamed === undefined) return undefined;
    // The result keeps the encoding of the value it replaces.
    if (decoded === value) return prefix + renamed + suffix;
    if (/%2f/i.test(value)) return prefix + encodeURIComponent(renamed) + suffix;
    return encodeURI(prefix + renamed) + suffix;
  };

  // A `#` can belong to a file name: the whole value is tried before its path alone.
  const [, pathOnly, suffix] = /^([^?#]*)(.*)$/s.exec(assetPath) ?? [];
  return rewrite(assetPath, '') ?? (suffix ? rewrite(pathOnly, suffix) : undefined) ?? assetPath;
}

function replaceAssetPathsInAttributes(html: string, mappings: Record<string, string>): string {
  return html.replace(URL_ATTRIBUTE, (match: string, name: string, quoted: string) => {
    const quote = quoted[0];
    const value = quoted.slice(1, -1).replace(/&amp;/g, '&');
    const renamed = replaceAssetPath(value, mappings);
    if (renamed === value) return match;
    return `${name}${quote}${renamed.replace(/&/g, '&amp;')}${quote}`;
  });
}

export function replaceAssetPathsInLeafletBlocks(
  html: string,
  mappings: Record<string, string>,
  log?: LoggerPort
): { content: string; modified: boolean } {
  if (!html.includes('data-leaflet-block=')) {
    return { content: html, modified: false };
  }

  const $ = (load as (...args: unknown[]) => ReturnType<typeof load>)(
    html,
    { decodeEntities: false },
    false
  );
  const leafletElements = $('[data-leaflet-block]');

  if (leafletElements.length === 0) {
    return { content: html, modified: false };
  }

  let modified = false;

  for (const element of leafletElements.toArray()) {
    const blockDataJson = $(element).attr('data-leaflet-block');
    if (!blockDataJson) {
      continue;
    }

    try {
      const blockData = JSON.parse(blockDataJson) as {
        imageOverlays?: Array<{ path?: string }>;
      };

      if (blockData.imageOverlays && Array.isArray(blockData.imageOverlays)) {
        for (const overlay of blockData.imageOverlays) {
          if (overlay.path && typeof overlay.path === 'string') {
            const newPath = replaceAssetPath(overlay.path, mappings);
            if (newPath !== overlay.path) {
              log?.debug('Replacing Leaflet imageOverlay path', {
                old: overlay.path,
                new: newPath,
              });
              overlay.path = newPath;
              modified = true;
            }
          }
        }
      }

      if (modified) {
        $(element).attr('data-leaflet-block', JSON.stringify(blockData));
      }
    } catch (error) {
      log?.warn('Failed to parse Leaflet block JSON for asset path replacement', {
        error: error instanceof Error ? error.message : 'Unknown error',
      });
    }
  }

  return { content: $.html(), modified };
}

/** The same replacements as for the files, on a piece of HTML that is written afterwards. */
export function replaceAssetPathsInHtml(
  html: string,
  mappings: Record<string, string>,
  log?: LoggerPort
): string {
  const replaced = replaceAssetPathsInAttributes(html, mappings);
  return replaceAssetPathsInLeafletBlocks(replaced, mappings, log).content;
}

export async function replaceAssetPathsInHtmlFiles(
  contentRoot: string,
  mappings: Record<string, string>,
  log: LoggerPort
): Promise<number> {
  const htmlFiles = await findHtmlFiles(contentRoot);

  log.debug('Found HTML files for asset path replacement', {
    htmlFilesCount: htmlFiles.length,
    contentRoot,
  });

  if (htmlFiles.length === 0) {
    return 0;
  }

  let filesModified = 0;

  for (const htmlFile of htmlFiles) {
    const original = await fs.readFile(htmlFile, 'utf-8');
    let content = replaceAssetPathsInAttributes(original, mappings);
    let modified = content !== original;

    const leafletResult = replaceAssetPathsInLeafletBlocks(content, mappings, log);
    if (leafletResult.modified) {
      content = leafletResult.content;
      modified = true;
    }

    if (modified) {
      await writeFileAtomic(htmlFile, content);
      filesModified++;
      log.debug('Replaced asset paths in HTML file', {
        file: path.relative(contentRoot, htmlFile),
      });
    }
  }

  log.debug('Asset path replacement summary', {
    filesScanned: htmlFiles.length,
    filesModified,
  });

  return filesModified;
}

export function replaceAssetPathsInManifestPages(
  manifest: Manifest,
  mappings: Record<string, string>,
  log?: LoggerPort
): {
  modified: boolean;
  pagesModified: number;
  coverImagesUpdated: number;
  leafletOverlaysUpdated: number;
} {
  let pagesModified = 0;
  let coverImagesUpdated = 0;
  let leafletOverlaysUpdated = 0;

  for (const page of manifest.pages) {
    let pageModified = false;

    if (page.coverImage) {
      const newCoverImage = replaceAssetPath(page.coverImage, mappings);
      if (newCoverImage !== page.coverImage) {
        log?.debug('Replacing coverImage path in manifest', {
          route: page.route,
          old: page.coverImage,
          new: newCoverImage,
        });
        page.coverImage = newCoverImage;
        coverImagesUpdated++;
        pageModified = true;
      }
    }

    if (page.leafletBlocks && Array.isArray(page.leafletBlocks)) {
      for (const block of page.leafletBlocks as LeafletBlock[]) {
        if (block.imageOverlays && Array.isArray(block.imageOverlays)) {
          for (const overlay of block.imageOverlays) {
            if (overlay.path) {
              const newPath = replaceAssetPath(overlay.path, mappings);
              if (newPath !== overlay.path) {
                log?.debug('Replacing Leaflet imageOverlay path in manifest', {
                  route: page.route,
                  blockId: block.id,
                  old: overlay.path,
                  new: newPath,
                });
                overlay.path = newPath;
                leafletOverlaysUpdated++;
                pageModified = true;
              }
            }
          }
        }
      }
    }

    if (pageModified) {
      pagesModified++;
    }
  }

  return {
    modified: pagesModified > 0,
    pagesModified,
    coverImagesUpdated,
    leafletOverlaysUpdated,
  };
}
