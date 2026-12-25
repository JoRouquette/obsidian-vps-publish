import { promises as fs } from 'node:fs';
import path from 'node:path';

import type { LoggerPort, Manifest, ManifestPage } from '@core-domain';

import { MANIFEST_MIGRATIONS, readVersioned } from '../utils/schema-version.util';

/**
 * Service pour détecter les changements de slug entre deux versions du manifest
 * et construire automatiquement le canonicalMap pour les redirections 301.
 *
 * Logique:
 * - Compare les pages de l'ancien manifest avec le nouveau
 * - Identifie les pages dont le slug a changé (même vaultPath, route différente)
 * - Ajoute un mapping: ancien route → nouveau route dans canonicalMap
 */
export class SlugChangeDetectorService {
  constructor(private readonly logger?: LoggerPort) {}

  /**
   * Détecte les changements de slug et met à jour le canonicalMap.
   *
   * @param oldManifest - Manifest actuellement déployé en production
   * @param newManifest - Nouveau manifest généré par la session
   * @returns Nouveau manifest avec canonicalMap mis à jour
   */
  async detectAndUpdateCanonicalMap(
    oldManifest: Manifest | null,
    newManifest: Manifest
  ): Promise<Manifest> {
    const log = this.logger?.child({ service: 'SlugChangeDetector' });

    if (!oldManifest) {
      log?.debug('No old manifest found, skipping slug change detection');
      return newManifest;
    }

    // Initialiser canonicalMap (préserver les mappings existants)
    const canonicalMap = {
      ...(newManifest.canonicalMap || {}),
      ...(oldManifest.canonicalMap || {}),
    };
    let changesDetected = 0;

    const previousPages = this.matchPreviousPages(oldManifest.pages, newManifest.pages);

    // Comparer chaque nouvelle page avec son ancienne version
    for (const [newPage, oldPage] of previousPages) {
      // Vérifier si le route a changé
      if (oldPage.route !== newPage.route) {
        // Slug change détecté: ajouter mapping
        canonicalMap[oldPage.route] = newPage.route;
        changesDetected++;

        log?.info('Slug change detected', {
          relativePath: newPage.relativePath,
          oldRoute: oldPage.route,
          newRoute: newPage.route,
          action: 'Added 301 redirect mapping',
        });
      }
    }

    // Détecter les pages supprimées (optionnel: log warning)
    const keptPages = new Set(previousPages.values());
    for (const oldPage of oldManifest.pages) {
      if (!keptPages.has(oldPage)) {
        log?.warn('Page deleted', {
          relativePath: oldPage.relativePath,
          route: oldPage.route,
          note: 'Old route will remain in canonicalMap if already present',
        });
      }
    }

    if (changesDetected > 0) {
      log?.info('Canonical map updated', {
        newMappings: changesDetected,
        totalMappings: Object.keys(canonicalMap).length,
      });
    } else {
      log?.debug('No slug changes detected');
    }

    // Retourner manifest avec canonicalMap mis à jour
    return {
      ...newManifest,
      canonicalMap: Object.keys(canonicalMap).length > 0 ? canonicalMap : undefined,
    };
  }

  /**
   * Associe chaque page du nouveau manifest à sa version précédente, par vaultPath.
   *
   * relativePath est relatif à chaque dossier de vault configuré : deux notes peuvent
   * le partager. Il ne sert de repli (dossier renommé, ancien manifest sans vaultPath)
   * que s'il désigne une seule page de chaque côté.
   */
  private matchPreviousPages(
    oldPages: ManifestPage[],
    newPages: ManifestPage[]
  ): Map<ManifestPage, ManifestPage> {
    const oldByVaultPath = this.indexUniquePages(oldPages, (page) => page.vaultPath);
    const oldByRelativePath = this.indexUniquePages(oldPages, (page) => page.relativePath);
    const newByRelativePath = this.indexUniquePages(newPages, (page) => page.relativePath);
    const newVaultPaths = new Set(newPages.map((page) => page.vaultPath));
    const matches = new Map<ManifestPage, ManifestPage>();

    for (const newPage of newPages) {
      const sameNote = newPage.vaultPath ? oldByVaultPath.get(newPage.vaultPath) : undefined;
      if (sameNote) {
        matches.set(newPage, sameNote);
        continue;
      }

      const relativePath = newPage.relativePath;
      if (!relativePath || !newByRelativePath.has(relativePath)) {
        continue;
      }
      const candidate = oldByRelativePath.get(relativePath);
      const candidateKeepsItsPath =
        !!candidate?.vaultPath && newVaultPaths.has(candidate.vaultPath);
      if (candidate && !candidateKeepsItsPath) {
        matches.set(newPage, candidate);
      }
    }

    return matches;
  }

  private indexUniquePages(
    pages: ManifestPage[],
    keyOf: (page: ManifestPage) => string | undefined
  ): Map<string, ManifestPage> {
    const index = new Map<string, ManifestPage>();
    const shared = new Set<string>();

    for (const page of pages) {
      const key = keyOf(page);
      if (!key) {
        continue;
      }
      if (index.has(key)) {
        shared.add(key);
      }
      index.set(key, page);
    }
    for (const key of shared) {
      index.delete(key);
    }

    return index;
  }

  /**
   * Charge le manifest actuellement déployé en production.
   * Utilisé pour comparaison avec le nouveau manifest de session.
   */
  async loadProductionManifest(contentRoot: string): Promise<Manifest | null> {
    const manifestPath = path.join(contentRoot, '_manifest.json');

    try {
      const raw = await fs.readFile(manifestPath, 'utf-8');
      const manifest = readVersioned(JSON.parse(raw), MANIFEST_MIGRATIONS) as Manifest;

      this.logger?.debug('Production manifest loaded', {
        path: manifestPath,
        pagesCount: manifest.pages.length,
        hasCanonicalMap: !!manifest.canonicalMap,
      });

      return manifest;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        this.logger?.debug('No production manifest found (first deployment?)');
        return null;
      }

      this.logger?.warn('Failed to load production manifest', {
        path: manifestPath,
        error: error instanceof Error ? error.message : String(error),
      });
      return null;
    }
  }

  /**
   * Nettoie le canonicalMap en supprimant les mappings obsolètes.
   * Un mapping est obsolète si la destination (newRoute) n'existe plus, ou si la source
   * (oldRoute) est de nouveau la route d'une page : la redirection la masquerait.
   */
  cleanupCanonicalMap(manifest: Manifest): Manifest {
    if (!manifest.canonicalMap || Object.keys(manifest.canonicalMap).length === 0) {
      return manifest;
    }

    const currentRoutes = new Set(manifest.pages.map((p) => p.route));
    const cleanedMap: Record<string, string> = {};
    let removed = 0;

    for (const [oldRoute, newRoute] of Object.entries(manifest.canonicalMap)) {
      if (currentRoutes.has(newRoute) && !currentRoutes.has(oldRoute)) {
        cleanedMap[oldRoute] = newRoute;
      } else {
        removed++;
        this.logger?.debug('Removing obsolete canonical mapping', {
          from: oldRoute,
          to: newRoute,
          reason: currentRoutes.has(oldRoute)
            ? 'Source route belongs to a page again'
            : 'Destination route no longer exists',
        });
      }
    }

    if (removed > 0) {
      this.logger?.info('Canonical map cleaned', {
        removedMappings: removed,
        remainingMappings: Object.keys(cleanedMap).length,
      });
    }

    return {
      ...manifest,
      canonicalMap: Object.keys(cleanedMap).length > 0 ? cleanedMap : undefined,
    };
  }
}
