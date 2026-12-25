import fs from 'node:fs/promises';
import path from 'node:path';

import { summarizePublicationChanges } from '@core-application';
import {
  type LoggerPort,
  type Manifest,
  type ManifestAsset,
  type ManifestPage,
  MassDeleteBlockedError,
  type PipelineSignature,
  type PromotionStats,
  type SiteLocale,
  StaleBaseRevisionError,
} from '@core-domain';
import { Mutex } from 'async-mutex';

import { ADMIN_REVOKED_TOKENS_FILE, EnvConfig } from '../config/env-config';
import { SlugChangeDetectorService } from '../sessions/slug-change-detector.service';
import { copyFileAtomic, writeFileAtomic } from '../utils/atomic-write.util';
import { assertSafeId } from '../utils/safe-id.util';
import { MANIFEST_MIGRATIONS, readVersioned, SCHEMA_VERSION } from '../utils/schema-version.util';
import { type PublishedRoots, REVISIONS_DIR } from './published-roots';
import { sessionNotesRoot } from './session-notes-file.storage';

/**
 * Written in the content root before a promotion touches it, removed once the promotion is
 * complete. A replay of the same session reuses its target revision and its removed routes.
 * The dot name keeps it out of `/content` (static server ignores dotfiles).
 */
export interface PromotionIntent {
  sessionId: string;
  /** Production revision the session was built on (filled by the base revision check). */
  baseRevision?: string;
  targetRevision?: string;
  /** Routes removed by the promotion: a replay that finds the new manifest must still delete them. */
  deletedRoutes?: string[];
}

const PROMOTION_INTENT_FILE = '.promotion-intent.json';

/**
 * Gère le cycle de vie du répertoire de staging pour une session.
 * - Chaque session écrit dans /content/.staging/<sessionId> et /assets/.staging/<sessionId>.
 * - Lors du finish (non aborted), on nettoie la racine et on promeut le staging en production.
 */
export class StagingManager {
  private readonly promotionMutex = new Mutex();

  constructor(
    private readonly contentRoot: string,
    private readonly assetsRoot: string,
    private readonly logger?: LoggerPort,
    private readonly sessionsRoot?: string,
    /** Where the current publication is read, when it differs from the base roots. */
    private readonly published?: PublishedRoots
  ) {}

  /** The configured base root, not the served revision (used by slug change detection). */
  get contentRootPath(): string {
    return this.contentRoot;
  }

  /** Content root of the publication served now. */
  get publishedContentRoot(): string {
    return this.published?.contentRoot() ?? this.contentRoot;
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

  private normalizeManifest(manifest: Manifest): Manifest {
    return {
      ...manifest,
      pages: manifest.pages.map((page) => ({
        ...page,
        route: this.normalizeRoute(page.route) ?? page.route,
      })),
      folderDisplayNames: this.normalizeRouteKeyRecord(manifest.folderDisplayNames),
      canonicalMap: this.normalizeRouteMap(manifest.canonicalMap),
    };
  }

  contentStagingPath(sessionId: string): string {
    return path.join(this.contentRoot, '.staging', sessionId);
  }

  assetsStagingPath(sessionId: string): string {
    return path.join(this.assetsRoot, '.staging', sessionId);
  }

  /**
   * Promotes staged content to production with manifest merge and selective synchronization.
   *
   * Key features:
   * - Manifest merge: staging pages + unchanged production pages (inter-publication deduplication)
   * - HTML cleanup: deleted pages' HTML files are removed
   * - Asset sync: new assets copied, referenced assets kept, obsolete deleted
   * - Pipeline signature: updated from session or staging manifest
   * - Site locale: injected for HTML lang and PWA
   *
   * CRITICAL: Mutex protects the entire promotion sequence to prevent race conditions.
   *
   * @param sessionId - Session identifier
   * @param allCollectedRoutes - All routes collected from the vault, used to detect deleted pages
   * @param pipelineSignature - Pipeline signature from session (PHASE 7 fix)
   * @param locale - Site locale from plugin settings (en/fr)
   * @param contentRevision - Revision stamped on the promoted content
   * @param options.keepStaging - Leave the content and assets staging in place. The caller then
   *   owns the release (`releaseStaging`): a promotion that is replayed after an interruption
   *   needs the assets staging, or the asset sync would treat every production asset as obsolete.
   * @param options.baseRevision - Production revision the session was created on. When production
   *   moved since (and this is not the replay of the session's own promotion), the promotion throws
   *   `StaleBaseRevisionError` before writing anything. Undefined: no check.
   * @param options.unchangedAssetHashes - Hashes of the assets that the plugin skipped because they
   *   are already published and still referenced. The production assets with one of these hashes stay
   *   in the manifest (unless the staging brings the same path). Undefined (older plugin): every
   *   production asset stays. An empty list: no production asset stays.
   * @param options.allowEmptyStaging - The session uploaded no note (nothing changed, or pages only
   *   left the vault): without staging manifest, the promotion starts from the production manifest
   *   and only applies the removals. It needs `allCollectedRoutes` and a published site.
   * @returns PromotionStats with deduplication metrics
   */
  async promoteSession(
    sessionId: string,
    allCollectedRoutes?: string[],
    pipelineSignature?: unknown,
    locale?: SiteLocale,
    contentRevision?: string,
    options?: {
      keepStaging?: boolean;
      baseRevision?: string;
      unchangedAssetHashes?: readonly string[];
      /**
       * Revision being built: the promotion writes there instead of the base roots, and keeps no
       * intent, the revision store owning the replay.
       */
      target?: { contentRoot: string; assetsRoot: string };
      /**
       * The session carries the list of vault notes: a publication that sends no note (only
       * removals) is then built from production, instead of failing for lack of staging manifest.
       */
      allowEmptyStaging?: boolean;
      /** Assets sent with no note and no vault list: nothing says which pages to keep. */
      refuseEmptyStaging?: boolean;
      /** Refuses a promotion that removes more than `maxRatio` of the pages. 0: no check. */
      deletionGuard?: { maxRatio: number; emptyVault: boolean; allowed: boolean };
    }
  ): Promise<PromotionStats> {
    const stagingContent = this.contentStagingPath(sessionId);
    const stagingAssets = this.assetsStagingPath(sessionId);

    await fs.mkdir(stagingContent, { recursive: true });
    await fs.mkdir(stagingAssets, { recursive: true });

    this.logger?.debug('Promoting staged content with manifest merge', {
      sessionId,
      stagingContent,
      stagingAssets,
      allCollectedRoutesCount: allCollectedRoutes?.length,
    });

    // CRITICAL SECTION: Entire promotion must be atomic (mutex protected)
    const promotionStats = await this.promotionMutex.runExclusive(async () => {
      this.logger?.debug('Acquired promotion mutex, starting atomic promotion', { sessionId });

      const target = options?.target;
      const contentRoot = target?.contentRoot ?? this.contentRoot;
      const assetsRoot = target?.assetsRoot ?? this.assetsRoot;

      // Step 1: Load manifests BEFORE any filesystem operations
      const productionManifest = await this.loadManifestFromProduction(contentRoot);
      let stagingManifest = await this.loadManifestFromStaging(sessionId);
      const previousIntent = target ? null : await this.readPromotionIntent(sessionId);

      // Step 1.5: Refuse a session built on an older production. The replay of this session's
      // interrupted promotion is exempt: production then holds its base or its target revision.
      const baseRevision = options?.baseRevision ?? previousIntent?.baseRevision;
      const productionRevision = productionManifest?.contentRevision;
      const isReplay =
        previousIntent !== null &&
        (productionRevision === previousIntent.targetRevision ||
          productionRevision === previousIntent.baseRevision);
      if (baseRevision !== undefined && productionRevision !== baseRevision && !isReplay) {
        throw new StaleBaseRevisionError(baseRevision, productionRevision);
      }

      // A session without note stages at most its assets: the pages come from production.
      if (options?.refuseEmptyStaging) {
        stagingManifest = null;
      } else if (
        options?.allowEmptyStaging &&
        productionManifest &&
        !stagingManifest?.pages.length
      ) {
        stagingManifest = {
          ...productionManifest,
          sessionId,
          pages: [],
          assets: stagingManifest?.assets,
        };
      }
      if (!stagingManifest) {
        throw new Error(`Staging manifest not found for session ${sessionId}`);
      }

      // Step 2: Build final manifest with merged pages
      const stagingRoutes = new Set(stagingManifest.pages.map((p) => p.route));

      // Keep production pages whose routes are NOT in staging (unchanged notes).
      // When available, also require the route to still exist in the vault snapshot.
      let unchangedPages: ManifestPage[] = [];

      if (allCollectedRoutes) {
        const collectedRoutesSet = new Set(allCollectedRoutes);
        // Only keep production pages that are:
        // 1. NOT in staging (not modified)
        // 2. Still present in vault (in allCollectedRoutes)
        unchangedPages =
          productionManifest?.pages.filter(
            (p) => !stagingRoutes.has(p.route) && collectedRoutesSet.has(p.route)
          ) ?? [];
      } else {
        // Fallback: keep all production pages not in staging (conservative)
        unchangedPages = productionManifest?.pages.filter((p) => !stagingRoutes.has(p.route)) ?? [];
      }

      // The plugin skips the assets already published, so the staging lists the new ones only.
      const stagedAssets = stagingManifest.assets ?? [];
      const stagedAssetPaths = new Set(stagedAssets.map((asset) => asset.path));
      const declaredHashes = options?.unchangedAssetHashes
        ? new Set(options.unchangedAssetHashes)
        : undefined;
      const unchangedAssets = (productionManifest?.assets ?? []).filter(
        (asset) =>
          !stagedAssetPaths.has(asset.path) && (!declaredHashes || declaredHashes.has(asset.hash))
      );

      const mergedManifest: Manifest = this.normalizeManifest({
        ...stagingManifest,
        assets:
          stagingManifest.assets || unchangedAssets.length > 0
            ? [...stagedAssets, ...unchangedAssets]
            : stagingManifest.assets,
        pages: [
          ...stagingManifest.pages, // New/updated pages from staging
          ...unchangedPages, // Unchanged pages from production
        ],
        // Update pipelineSignature from session or staging (PHASE 7 fix)
        pipelineSignature: (pipelineSignature ?? stagingManifest.pipelineSignature) as
          | PipelineSignature
          | undefined,
        // Site locale from plugin settings (for HTML lang and PWA)
        locale: locale ?? stagingManifest.locale ?? productionManifest?.locale,
        // Publication revision for traceability and cache coherence
        contentRevision,
      });

      // Redirects compare production with the merged site: the staging manifest only holds the
      // notes sent by this session, so every other page would look deleted.
      const slugDetector = new SlugChangeDetectorService(this.logger);
      const finalManifest = slugDetector.cleanupCanonicalMap(
        await slugDetector.detectAndUpdateCanonicalMap(productionManifest, mergedManifest)
      );

      this.logger?.debug('Manifest merge prepared', {
        sessionId,
        stagingPages: stagingManifest.pages.length,
        unchangedPages: unchangedPages.length,
        finalPages: finalManifest.pages.length,
      });

      // Step 3: Detect deleted pages using the vault route snapshot when available.
      const finalRoutes = new Set(finalManifest.pages.map((p) => p.route));
      let deletedPages: ManifestPage[] = [];

      if (allCollectedRoutes) {
        // Deleted pages are in production but no longer present in the current vault route set.
        const collectedRoutesSet = new Set(allCollectedRoutes);
        deletedPages =
          productionManifest?.pages.filter((p) => !collectedRoutesSet.has(p.route)) ?? [];
        this.logger?.debug('Deleted pages detection (using allCollectedRoutes)', {
          productionPages: productionManifest?.pages.length,
          collectedRoutes: allCollectedRoutes.length,
          deletedPages: deletedPages.length,
        });
      } else {
        // Fallback: deleted pages = in production but not in final
        // This is conservative (treats skipped notes as unchanged, not deleted)
        deletedPages = productionManifest?.pages.filter((p) => !finalRoutes.has(p.route)) ?? [];
        this.logger?.warn('Deleted pages detection (fallback: no allCollectedRoutes)', {
          productionPages: productionManifest?.pages.length,
          finalPages: finalManifest.pages.length,
          deletedPages: deletedPages.length,
        });
      }

      // Step 3.5: Stop before any write when the publication would remove too much of the site.
      // An interrupted promotion already passed this check.
      const guard = options?.deletionGuard;
      if (guard && guard.maxRatio > 0 && !guard.allowed && !isReplay) {
        const { removed, previousTotal } = summarizePublicationChanges(
          productionManifest?.pages ?? [],
          finalManifest.pages,
          stagingRoutes
        );
        if (
          previousTotal > 0 &&
          (guard.emptyVault || removed.length / previousTotal > guard.maxRatio)
        ) {
          throw new MassDeleteBlockedError(removed.length, previousTotal, guard.emptyVault);
        }
      }

      // Step 4: Record the intent before any write to production. Order from here on: copy,
      // manifest, removals, assets. A stop leaves a superset of the old site that a replay of
      // the same session completes (it still deletes the routes the first run had to remove).
      const deletedRoutes = [
        ...new Set([
          ...(previousIntent?.deletedRoutes ?? []),
          ...deletedPages.map((page) => page.route),
        ]),
      ].filter((route) => !finalRoutes.has(route));
      const intentPath = path.join(this.contentRoot, PROMOTION_INTENT_FILE);
      await fs.mkdir(contentRoot, { recursive: true });
      if (!target) {
        await writeFileAtomic(
          intentPath,
          JSON.stringify(
            {
              sessionId,
              baseRevision,
              targetRevision: contentRevision,
              deletedRoutes,
            } satisfies PromotionIntent,
            null,
            2
          )
        );
      }

      // Step 5: Copy staged content to production (new/updated files, not the staging manifest)
      await this.copyDirContents(stagingContent, contentRoot, true);

      // Step 6: Save final manifest to production (atomic: never a truncated manifest)
      const finalManifestPath = path.join(contentRoot, '_manifest.json');
      await writeFileAtomic(
        finalManifestPath,
        JSON.stringify(
          {
            schemaVersion: SCHEMA_VERSION,
            ...finalManifest,
            createdAt: finalManifest.createdAt.toISOString(),
            lastUpdatedAt: finalManifest.lastUpdatedAt.toISOString(),
            pages: finalManifest.pages.map((p) => ({
              ...p,
              route: this.normalizeRoute(p.route) ?? p.route,
              publishedAt: p.publishedAt.toISOString(),
            })),
            assets: finalManifest.assets?.map((a) => ({
              ...a,
              uploadedAt: a.uploadedAt.toISOString(),
            })),
          },
          null,
          2
        )
      );

      this.logger?.info('Manifest merged and saved to production', {
        sessionId,
        stagingPages: stagingManifest.pages.length,
        unchangedPages: unchangedPages.length,
        deletedPages: deletedRoutes.length,
        finalPages: finalManifest.pages.length,
      });

      // Step 7: Delete HTML files for deleted pages
      if (deletedRoutes.length > 0) {
        this.logger?.info('Deleting HTML files for removed pages', {
          sessionId,
          count: deletedRoutes.length,
        });

        for (const route of deletedRoutes) {
          // Construct HTML path from route (e.g., /notes/note1 → /content/notes/note1.html)
          // NotesFileSystemStorage creates slug.html, not slug/index.html
          const routeSegments = route.split('/').filter(Boolean);
          const htmlPath = path.join(
            contentRoot,
            ...routeSegments.slice(0, -1),
            `${routeSegments[routeSegments.length - 1]}.html`
          );

          try {
            await fs.unlink(htmlPath);
            this.logger?.debug('Deleted HTML for removed page', { route, path: htmlPath });
          } catch (err) {
            // File might not exist (e.g., custom index), log warning only
            if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
              this.logger?.warn('Failed to delete HTML for removed page', {
                route,
                path: htmlPath,
                error: err instanceof Error ? err.message : String(err),
              });
            }
          }
        }
      }

      // Step 8: Synchronize assets (copy new, keep referenced, delete obsolete)
      const referencedAssetPaths = new Set<string>(
        finalManifest.assets?.map((asset) => asset.path) ?? []
      );
      await this.synchronizeAssets(stagingAssets, referencedAssetPaths, assetsRoot);

      // Step 9: Without keepStaging the caller has no later step: nothing left for a replay.
      // With it, the intent stays until `releaseStaging`, so a stop before `completed` replays.
      if (!options?.keepStaging) {
        await fs.rm(intentPath, { force: true });
      }

      // Calculate promotion statistics for observability
      const finalAssetsCount = finalManifest.assets?.length ?? 0;
      const stagingAssetsCount = stagingManifest.assets?.length ?? 0;

      const promotionStats: PromotionStats = {
        notesPublished: stagingManifest.pages.length,
        notesDeduplicated: unchangedPages.length,
        notesDeleted: deletedRoutes.length,
        assetsPublished: stagingAssetsCount,
        assetsDeduplicated: Math.max(0, finalAssetsCount - stagingAssetsCount),
      };

      this.logger?.debug('Promotion completed atomically, releasing mutex', {
        sessionId,
        promotionStats,
      });

      return promotionStats;
    });

    if (!options?.keepStaging) {
      await this.cleanupStaging(sessionId);
    }

    this.logger?.debug('Staging promoted to production roots', { sessionId, promotionStats });

    return promotionStats;
  }

  /**
   * Intent left by an interrupted promotion of this session, or null (none, another session's,
   * or unreadable). Never throws: without it, the finalization draws a new revision.
   */
  async readPromotionIntent(sessionId: string): Promise<PromotionIntent | null> {
    const intentPath = path.join(this.contentRoot, PROMOTION_INTENT_FILE);
    try {
      const intent = JSON.parse(await fs.readFile(intentPath, 'utf8')) as PromotionIntent;
      return intent.sessionId === sessionId ? intent : null;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
        this.logger?.warn('Could not read the promotion intent', {
          intentPath,
          error: err instanceof Error ? err.message : String(err),
        });
      }
      return null;
    }
  }

  /** Removes the staging and the promotion intent of a session whose promotion is recorded done. */
  async releaseStaging(sessionId: string): Promise<void> {
    await this.cleanupStaging(sessionId);
    if (await this.readPromotionIntent(sessionId)) {
      await fs.rm(path.join(this.contentRoot, PROMOTION_INTENT_FILE), { force: true });
    }
    this.logger?.debug('Staging released', { sessionId });
  }

  async discardSession(sessionId: string): Promise<void> {
    // Resolved first: it refuses an unsafe id before anything is deleted.
    const notesRoot = sessionNotesRoot(this.contentRoot, sessionId);
    const contentStage = this.contentStagingPath(sessionId);
    const assetsStage = this.assetsStagingPath(sessionId);
    await fs.rm(contentStage, { recursive: true, force: true });
    await fs.rm(assetsStage, { recursive: true, force: true });
    // An aborted session will never be finalized: its raw notes are of no use any more.
    await fs.rm(notesRoot, { recursive: true, force: true });
    this.logger?.debug('Discarded staging session', { sessionId });
  }

  /**
   * Supprime totalement le contenu et les assets (y compris le staging).
   * Le rÇ¸pertoire racine reste prÇ¸sent mais vidÇ¸.
   */
  async purgeAll(): Promise<void> {
    this.logger?.warn('Purging all content and assets from VPS');
    await this.clearRootExcept(this.contentRoot, [REVISIONS_DIR]);
    await this.clearRootExcept(this.assetsRoot, [REVISIONS_DIR]);
    if (this.sessionsRoot) {
      // The admin tokens revoked at logout must stay revoked after a restart.
      const revoked = EnvConfig.adminRevokedTokensFile() ?? ADMIN_REVOKED_TOKENS_FILE;
      await this.clearRootExcept(this.sessionsRoot, [path.basename(revoked)]);
    }
    this.logger?.debug('Content, assets and sessions purged');
  }

  private async cleanupStaging(sessionId: string) {
    assertSafeId(sessionId, 'session id');
    const contentStage = this.contentStagingPath(sessionId);
    const assetsStage = this.assetsStagingPath(sessionId);
    await fs.rm(contentStage, { recursive: true, force: true });
    await fs.rm(assetsStage, { recursive: true, force: true });
  }

  private async clearRootExcept(root: string, keep: string[]) {
    await fs.mkdir(root, { recursive: true });
    const entries = await fs.readdir(root, { withFileTypes: true });
    for (const entry of entries) {
      if (keep.includes(entry.name)) continue;
      const full = path.join(root, entry.name);
      await fs.rm(full, { recursive: true, force: true });
    }
  }

  private async copyDirContents(src: string, dest: string, skipRootManifest = false) {
    await fs.mkdir(dest, { recursive: true });
    const entries = await fs.readdir(src, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.name === '_raw-notes') {
        this.logger?.debug('Skipping raw notes cache during promotion', { path: entry.name });
        continue;
      }
      // The production manifest is written after the copy, from the merge: copying the staging
      // one would replace the old manifest by a partial one before the new one is ready.
      if (entry.name === '_manifest.json' && skipRootManifest) {
        continue;
      }
      const from = path.join(src, entry.name);
      const to = path.join(dest, entry.name);
      if (entry.isDirectory()) {
        await this.copyDirContents(from, to);
      } else if (entry.isFile()) {
        await copyFileAtomic(from, to);
      }
    }
  }

  /**
   * Pages currently published in production that the promotion keeps (empty when nothing is
   * published yet). Used as lookup-only wikilink targets when a session only re-uploads changed
   * notes, so that a link never points to a page that the promotion removes. It follows the same
   * rule as the promotion: only the pages without vault path and the pages whose note is in the
   * inventory of the vault paths. Without an inventory (old plugin) the promotion keeps the staging
   * pages only, so no production page is a link target.
   */
  async loadProductionPages(vaultPaths?: readonly string[]): Promise<ManifestPage[]> {
    const manifest = await this.loadManifestFromProduction();
    const pages = manifest?.pages ?? [];
    if (!vaultPaths) {
      return [];
    }
    const inVault = new Set(vaultPaths);
    return pages.filter((page) => !page.vaultPath || inVault.has(page.vaultPath));
  }

  /** Every page of the published manifest (empty when nothing is published yet). */
  async loadAllProductionPages(): Promise<ManifestPage[]> {
    const manifest = await this.loadManifestFromProduction();
    return manifest?.pages ?? [];
  }
  /**
   * Loads manifest from production content root
   * Used for inter-publication note deduplication and manifest merge
   */
  private async loadManifestFromProduction(
    contentRoot: string = this.publishedContentRoot
  ): Promise<Manifest | null> {
    const manifestPath = path.join(contentRoot, '_manifest.json');
    try {
      const raw = await fs.readFile(manifestPath, 'utf8');
      const parsed = readVersioned(JSON.parse(raw), MANIFEST_MIGRATIONS) as {
        sessionId?: string;
        createdAt?: string;
        lastUpdatedAt?: string;
        pages?: unknown[];
        folderDisplayNames?: Record<string, string>;
        canonicalMap?: Record<string, string>;
        assets?: unknown[];
        pipelineSignature?: unknown;
        contentRevision?: string;
      };

      // Deserialize dates for pages
      const pages: ManifestPage[] = Array.isArray(parsed.pages)
        ? (parsed.pages.map((p: unknown) => ({
            ...(p as Record<string, unknown>),
            route: this.normalizeRoute((p as Record<string, unknown>).route as string) ?? '',
            publishedAt: new Date(((p as Record<string, unknown>).publishedAt as number) ?? 0),
          })) as ManifestPage[])
        : [];

      // Deserialize dates for assets
      const assets: ManifestAsset[] | undefined = Array.isArray(parsed.assets)
        ? (parsed.assets.map((a: unknown) => ({
            ...(a as Record<string, unknown>),
            uploadedAt: new Date(((a as Record<string, unknown>).uploadedAt as number) ?? 0),
          })) as ManifestAsset[])
        : undefined;

      return {
        sessionId: parsed.sessionId ?? '',
        createdAt: new Date(parsed.createdAt ?? 0),
        lastUpdatedAt: new Date(parsed.lastUpdatedAt ?? 0),
        pages,
        folderDisplayNames: this.normalizeRouteKeyRecord(parsed.folderDisplayNames),
        canonicalMap: this.normalizeRouteMap(parsed.canonicalMap),
        assets,
        pipelineSignature: parsed.pipelineSignature as PipelineSignature | undefined,
        contentRevision: parsed.contentRevision,
      };
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
        this.logger?.debug('No production manifest found (first publish)');
        return null;
      }
      this.logger?.error('Failed to load production manifest', {
        manifestPath,
        error: err instanceof Error ? err.message : String(err),
      });
      // Read as "nothing published", it would let a publication replace the whole site.
      throw new Error('The published manifest cannot be read: nothing was published', {
        cause: err,
      });
    }
  }

  /**
   * Loads manifest from staging directory
   */
  private async loadManifestFromStaging(sessionId: string): Promise<Manifest | null> {
    const manifestPath = path.join(this.contentStagingPath(sessionId), '_manifest.json');
    try {
      const raw = await fs.readFile(manifestPath, 'utf8');
      const parsed = readVersioned(JSON.parse(raw), MANIFEST_MIGRATIONS) as {
        sessionId?: string;
        createdAt?: string;
        lastUpdatedAt?: string;
        pages?: unknown[];
        folderDisplayNames?: Record<string, string>;
        canonicalMap?: Record<string, string>;
        assets?: unknown[];
        pipelineSignature?: unknown;
      };

      // Deserialize dates for pages
      const pages: ManifestPage[] = Array.isArray(parsed.pages)
        ? (parsed.pages.map((p: unknown) => ({
            ...(p as Record<string, unknown>),
            route: this.normalizeRoute((p as Record<string, unknown>).route as string) ?? '',
            publishedAt: new Date(((p as Record<string, unknown>).publishedAt as number) ?? 0),
          })) as ManifestPage[])
        : [];

      // Deserialize dates for assets
      const assets: ManifestAsset[] | undefined = Array.isArray(parsed.assets)
        ? (parsed.assets.map((a: unknown) => ({
            ...(a as Record<string, unknown>),
            uploadedAt: new Date(((a as Record<string, unknown>).uploadedAt as number) ?? 0),
          })) as ManifestAsset[])
        : undefined;

      return {
        sessionId: parsed.sessionId ?? '',
        createdAt: new Date(parsed.createdAt ?? 0),
        lastUpdatedAt: new Date(parsed.lastUpdatedAt ?? 0),
        pages,
        folderDisplayNames: this.normalizeRouteKeyRecord(parsed.folderDisplayNames),
        canonicalMap: this.normalizeRouteMap(parsed.canonicalMap),
        assets,
        pipelineSignature: parsed.pipelineSignature as PipelineSignature | undefined,
      };
    } catch (err) {
      this.logger?.warn('Failed to load manifest from staging, proceeding without asset sync', {
        sessionId,
        manifestPath,
        error: err instanceof Error ? err.message : String(err),
      });
      return null;
    }
  }

  /**
   * Synchronizes assets between staging and production based on manifest:
   * 1. Copy new assets from staging
   * 2. Keep existing assets referenced in manifest
   * 3. Delete obsolete assets not in manifest
   */
  private async synchronizeAssets(
    stagingAssets: string,
    referencedAssetPaths: Set<string>,
    assetsRoot: string = this.assetsRoot
  ): Promise<void> {
    const stats = {
      copied: 0,
      kept: 0,
      deleted: 0,
    };

    // Get list of assets currently in production
    const productionAssetsList = await this.listAllFiles(assetsRoot, ['.staging'], [REVISIONS_DIR]);
    const productionAssets = new Set(productionAssetsList);

    // Get list of assets in staging
    const stagingAssetsList = await this.listAllFiles(stagingAssets, []);

    // Copy new assets from staging to production
    for (const relativePath of stagingAssetsList) {
      const from = path.join(stagingAssets, relativePath);
      const to = path.join(assetsRoot, relativePath);
      await fs.mkdir(path.dirname(to), { recursive: true });
      await copyFileAtomic(from, to);
      stats.copied++;
    }

    // Delete obsolete assets from production (not in manifest and not in staging)
    for (const relativePath of productionAssets) {
      // Normalize path to match manifest format (use forward slashes)
      const normalizedPath = relativePath.split(path.sep).join('/');

      // Keep if referenced in manifest OR if it was just copied from staging
      if (referencedAssetPaths.has(normalizedPath) || stagingAssetsList.includes(relativePath)) {
        stats.kept++;
        continue;
      }

      // Delete obsolete asset
      const assetPath = path.join(assetsRoot, relativePath);
      await fs.rm(assetPath, { force: true });
      stats.deleted++;

      this.logger?.debug('Deleted obsolete asset', {
        path: relativePath,
        normalizedPath,
      });
    }

    this.logger?.info('Asset synchronization completed', stats);
  }

  /**
   * Lists all files recursively in a directory, returning relative paths
   */
  private async listAllFiles(
    dir: string,
    excludeDirs: string[],
    excludeAtTop: string[] = []
  ): Promise<string[]> {
    const files: string[] = [];

    try {
      const entries = await fs.readdir(dir, { withFileTypes: true });
      for (const entry of entries) {
        if (excludeDirs.includes(entry.name) || excludeAtTop.includes(entry.name)) {
          continue;
        }

        const fullPath = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          const subFiles = await this.listAllFiles(fullPath, excludeDirs);
          files.push(...subFiles.map((f) => path.join(entry.name, f)));
        } else if (entry.isFile()) {
          files.push(entry.name);
        }
      }
    } catch (err) {
      // Directory might not exist yet, return empty array
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
        this.logger?.warn('Error listing files', {
          dir,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }

    return files;
  }
}
