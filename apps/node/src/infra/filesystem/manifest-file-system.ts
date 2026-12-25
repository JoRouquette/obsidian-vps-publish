import { promises as fs } from 'node:fs';
import * as path from 'node:path';

import { type ManifestPort } from '@core-application';
import {
  type LoggerPort,
  type Manifest,
  type ManifestAsset,
  type ManifestPage,
  type PipelineSignature,
} from '@core-domain';
import { Mutex } from 'async-mutex';

import { writeFileAtomic } from '../utils/atomic-write.util';
import { MANIFEST_MIGRATIONS, readVersioned, SCHEMA_VERSION } from '../utils/schema-version.util';
import { renderFolderIndex, renderRootIndex } from './site-index-templates';

// Path-keyed mutex map to serialize concurrent writes to the same manifest file
const manifestMutexes = new Map<string, Mutex>();

export class ManifestFileSystem implements ManifestPort {
  constructor(
    private readonly root: string | (() => string),
    private readonly _logger?: LoggerPort
  ) {}

  /** Read at each use: the served revision changes while the process runs. */
  private get contentRoot(): string {
    return typeof this.root === 'function' ? this.root() : this.root;
  }

  /**
   * Get or create a mutex for this manifest's content root.
   * Ensures concurrent operations on the same manifest are serialized.
   */
  private getMutex(): Mutex {
    const key = this.contentRoot;
    let mutex = manifestMutexes.get(key);
    if (!mutex) {
      mutex = new Mutex();
      manifestMutexes.set(key, mutex);
    }
    return mutex;
  }

  /**
   * Atomically update the manifest using a callback.
   * Ensures exclusive access to prevent concurrent write conflicts.
   */
  async atomicUpdate(updater: (current: Manifest | null) => Promise<Manifest>): Promise<void> {
    const mutex = this.getMutex();
    await mutex.runExclusive(async () => {
      const current = await this.load();
      const updated = await updater(current);
      await this.save(updated);
    });
  }

  private manifestPath() {
    return path.join(this.contentRoot, '_manifest.json');
  }

  private normalizeRoute(route: string | undefined): string | undefined {
    if (!route) return route;

    const normalized = route
      .trim()
      .replace(/\\/g, '/')
      .replace(/\/{2,}/g, '/');
    if (!normalized || normalized === '/') {
      return '/';
    }

    return normalized.startsWith('/') ? normalized : `/${normalized.replace(/^\/+/, '')}`;
  }

  private normalizeRouteKeyRecord(
    record: Record<string, string> | undefined
  ): Record<string, string> | undefined {
    if (!record) return undefined;

    const normalizedEntries = Object.entries(record)
      .map(([key, value]) => [this.normalizeRoute(key) ?? key, value])
      .filter(([key, value]) => Boolean(key) && Boolean(value));

    return normalizedEntries.length > 0 ? Object.fromEntries(normalizedEntries) : undefined;
  }

  private normalizeRouteMap(
    record: Record<string, string> | undefined
  ): Record<string, string> | undefined {
    if (!record) return undefined;

    const normalizedEntries = Object.entries(record)
      .map(([key, value]) => [this.normalizeRoute(key) ?? key, this.normalizeRoute(value) ?? value])
      .filter(([key, value]) => Boolean(key) && Boolean(value));

    return normalizedEntries.length > 0 ? Object.fromEntries(normalizedEntries) : undefined;
  }

  async load(): Promise<Manifest | null> {
    try {
      const raw = await fs.readFile(this.manifestPath(), 'utf8');
      const parsed = readVersioned(JSON.parse(raw), MANIFEST_MIGRATIONS) as {
        pages?: unknown;
        sessionId?: string;
        createdAt?: string;
        lastUpdatedAt?: string;
        locale?: Manifest['locale'];
        contentRevision?: string;
        folderDisplayNames?: Record<string, string>;
        assets?: unknown;
        pipelineSignature?: unknown;
      };

      const pages: ManifestPage[] = Array.isArray(parsed.pages)
        ? parsed.pages.map((p) => {
            const page = p as ManifestPage & { publishedAt?: string | Date };
            return {
              ...page,
              route: this.normalizeRoute(page.route) ?? page.route,
              publishedAt: new Date(page.publishedAt ?? 0),
            };
          })
        : [];

      const assets = Array.isArray(parsed.assets)
        ? parsed.assets.map((a) => {
            const asset = a as ManifestAsset & { uploadedAt?: string | Date };
            return {
              ...asset,
              uploadedAt: new Date(asset.uploadedAt ?? 0),
            };
          })
        : undefined;

      const manifest: Manifest = {
        sessionId: parsed.sessionId ?? '',
        createdAt: new Date(parsed.createdAt ?? 0),
        lastUpdatedAt: new Date(parsed.lastUpdatedAt ?? 0),
        pages,
        locale: parsed.locale,
        contentRevision: parsed.contentRevision,
        folderDisplayNames: this.normalizeRouteKeyRecord(parsed.folderDisplayNames || undefined),
        canonicalMap: this.normalizeRouteMap(
          (parsed as { canonicalMap?: Record<string, string> }).canonicalMap
        ),
        assets,
        pipelineSignature: parsed.pipelineSignature as PipelineSignature | undefined, // PHASE 7: Load pipelineSignature
      };

      this._logger?.debug('Manifest loaded', {
        path: this.manifestPath(),
        pages: manifest.pages.length,
        folderDisplayNames: manifest.folderDisplayNames,
      });

      return manifest;
    } catch (error: unknown) {
      const code = (error as { code?: string } | undefined)?.code;
      if (code === 'ENOENT') {
        this._logger?.debug('No existing manifest found', { path: this.manifestPath() });
        return null;
      }

      this._logger?.error('Failed to load manifest', { path: this.manifestPath(), error });
      throw error;
    }
  }

  async save(manifest: Manifest): Promise<void> {
    try {
      await fs.mkdir(this.contentRoot, { recursive: true });

      const serializable = {
        schemaVersion: SCHEMA_VERSION,
        ...manifest,
        createdAt: manifest.createdAt.toISOString(),
        lastUpdatedAt: manifest.lastUpdatedAt.toISOString(),
        folderDisplayNames: this.normalizeRouteKeyRecord(manifest.folderDisplayNames),
        canonicalMap: this.normalizeRouteMap(manifest.canonicalMap),
        pages: manifest.pages.map((p) => {
          const serializedPage = {
            ...p,
            route: this.normalizeRoute(p.route) ?? p.route,
            publishedAt: p.publishedAt.toISOString(),
            // Explicitly include blocks to ensure they're serialized
            leafletBlocks: p.leafletBlocks ?? undefined,
          };

          // Debug log for pages with plugin blocks
          if (p.leafletBlocks && p.leafletBlocks.length > 0) {
            this._logger?.debug('Serializing page with Leaflet blocks', {
              title: p.title,
              route: p.route,
              blocksCount: p.leafletBlocks.length,
              blocks: p.leafletBlocks,
            });
          }

          return serializedPage;
        }),
      };

      await writeFileAtomic(this.manifestPath(), JSON.stringify(serializable, null, 2));
      this._logger?.debug('Manifest saved', { path: this.manifestPath() });
    } catch (error) {
      this._logger?.error('Failed to save manifest', { error });
      throw error;
    }
  }

  async rebuildIndex(manifest: Manifest, customIndexesHtml?: Map<string, string>): Promise<void> {
    this._logger?.debug('Rebuilding all indexes', {
      contentRoot: this.contentRoot,
      hasCustomContent: customIndexesHtml ? customIndexesHtml.size : 0,
    });
    const folders = this.buildFolderMap(manifest);
    const folderDisplayNames = this.buildFolderDisplayNameMap(manifest);

    const topDirs = [...folders.keys()]
      .filter((f) => f !== '/')
      .filter((f) => f.split('/').filter(Boolean).length === 1)
      .map((dir) => {
        const node = folders.get(dir)!;
        const count = (node.pages.length || 0) + (node.subfolders.size || 0);
        const displayName = folderDisplayNames.get(dir);
        return { name: dir.replace('/', ''), link: dir, count, displayName };
      });

    const rootCustomContent = customIndexesHtml?.get('/');
    await this.writeHtml(
      path.join(this.contentRoot, 'index.html'),
      renderRootIndex(topDirs, rootCustomContent)
    );
    this._logger?.debug('Root index.html written', {
      path: path.join(this.contentRoot, 'index.html'),
      hasCustomContent: !!rootCustomContent,
    });

    for (const [folder, data] of folders.entries()) {
      if (folder === '/') continue;

      const folderDir = path.join(this.contentRoot, ...folder.split('/').filter(Boolean));
      await fs.mkdir(folderDir, { recursive: true });

      const subfolders = [...data.subfolders].map((sf) => {
        const sfPath = folder === '/' ? `/${sf}` : `${folder}/${sf}`;
        const node = folders.get(sfPath);
        const count = (node?.pages.length || 0) + (node?.subfolders.size || 0);
        const displayName = folderDisplayNames.get(sfPath);
        return { name: sf, link: sfPath, count, displayName };
      });

      // Get custom content only for this exact folder (no inheritance)
      const folderCustomContent = customIndexesHtml?.get(folder);

      // Get displayName for current folder
      const currentFolderDisplayName = folderDisplayNames.get(folder);

      await this.writeHtml(
        path.join(folderDir, 'index.html'),
        renderFolderIndex(
          folder,
          data.pages,
          subfolders,
          folderCustomContent,
          currentFolderDisplayName
        )
      );
      this._logger?.debug('Folder index.html written', {
        folder,
        path: path.join(folderDir, 'index.html'),
        hasCustomContent: !!folderCustomContent,
      });
    }
    this._logger?.debug('All indexes rebuilt');
  }

  private buildFolderMap(
    manifest: Manifest
  ): Map<string, { pages: ManifestPage[]; subfolders: Set<string> }> {
    type Node = { pages: ManifestPage[]; subfolders: Set<string> };
    const map = new Map<string, Node>();

    // Always ensure root exists
    map.set('/', { pages: [], subfolders: new Set() });

    for (const p of manifest.pages) {
      const route = p.route;
      const segs = route.split('/').filter(Boolean);

      // Build all parent folders in the path
      let parent = '/';
      for (let i = 0; i < segs.length - 1; i++) {
        const folder = '/' + segs.slice(0, i + 1).join('/');
        if (!map.has(folder)) {
          map.set(folder, { pages: [], subfolders: new Set() });
        }
        // Register subfolder in its parent
        map.get(parent)!.subfolders.add(segs[i]);
        parent = folder;
      }

      // Add page to its parent folder ONLY if it's not a custom index page
      // Custom index pages are used for custom content injection, not listed
      const shouldList = !p.isCustomIndex && p.slug.value !== 'index';

      if (shouldList) {
        const parentFolder = segs.length === 0 ? '/' : '/' + segs.slice(0, -1).join('/');
        if (!map.has(parentFolder)) {
          map.set(parentFolder, { pages: [], subfolders: new Set() });
        }
        map.get(parentFolder)!.pages.push(p);
      }
    }

    this._logger?.debug('Folder map built', { folderCount: map.size });
    return map;
  }

  private buildFolderDisplayNameMap(manifest: Manifest): Map<string, string> {
    const displayNames = new Map<string, string>();

    // Load displayNames from manifest.folderDisplayNames
    if (manifest.folderDisplayNames) {
      for (const [route, displayName] of Object.entries(manifest.folderDisplayNames)) {
        displayNames.set(route, displayName);
      }
    }

    this._logger?.debug('Folder displayName map built', { count: displayNames.size });
    return displayNames;
  }

  private async writeHtml(filePath: string, html: string) {
    try {
      await fs.mkdir(path.dirname(filePath), { recursive: true });
      await writeFileAtomic(filePath, html);
      this._logger?.debug('HTML file written', { filePath });
    } catch (error) {
      this._logger?.error('Failed to write HTML file', { filePath, error });
      throw error;
    }
  }
}
