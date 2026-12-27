import {
  buildBasePage,
  buildExportDefinitions,
  ComputeRoutingService,
  locateBaseFolder,
} from '@core-application';
import type { BaseLinkResolver, BaseView } from '@core-domain/entities/base-view';
import type { PublishableNote } from '@core-domain/entities/publishable-note';
import type { RouteTreeConfig } from '@core-domain/entities/route-node';
import type { SanitizationRules } from '@core-domain/entities/sanitization-rules';
import type { CancellationPort } from '@core-domain/ports/cancellation-port';
import type { LoggerPort } from '@core-domain/ports/logger-port';

import { BaseNotFoundError } from './base-not-found.error';
import {
  type BaseExtractionHost,
  type BaseFailureReason,
  extractBaseView,
  type ExtractBaseViewOptions,
} from './extract-base-view';
import { BASE_EXPORT_VIEW_TYPE } from './obsidian-base-host';

export type BaseWarning = 'error-value' | 'view-skipped' | 'newer-version';

export interface BaseIssue<T> {
  basePath: string;
  reason: T;
}

export interface BuildBasePagesParams {
  basePaths: readonly string[];
  routeTree: RouteTreeConfig;
  vpsId: string;
  /** Notes publiées sur ce VPS par cette publication. */
  notes: readonly PublishableNote[];
  excludedPropertyKeys: readonly string[];
  excludedTags: readonly string[];
  cleanupRules: readonly SanitizationRules[];
  host: BaseExtractionHost;
  /** Contenu décodé d'un `.base` ; lève si le fichier manque ou ne se décode pas. */
  readBaseDocument(basePath: string): Promise<unknown>;
  resolveLink: BaseLinkResolver;
  generateId(): string;
  logger: LoggerPort;
  cancellation?: CancellationPort;
  extraction?: Omit<ExtractBaseViewOptions, 'cancellation'>;
}

export interface BuildBasePagesResult {
  pages: PublishableNote[];
  failures: Array<BaseIssue<BaseFailureReason>>;
  warnings: Array<BaseIssue<BaseWarning>>;
}

/**
 * Une base donne une page envoyée comme une note, ou un échec. Aucune valeur d'une base
 * ne doit entrer dans les journaux, les échecs ni les avertissements.
 */
export async function buildBasePages(params: BuildBasePagesParams): Promise<BuildBasePagesResult> {
  const result: BuildBasePagesResult = { pages: [], failures: [], warnings: [] };
  if (params.basePaths.length === 0) return result;

  const routing = new ComputeRoutingService(params.logger);
  // Une note à la fois : les collisions entre notes restent l'affaire du serveur.
  const addressesOf = (note: PublishableNote): string[] => {
    const { fullPath, slug } = routing.process([note])[0].routing;
    // Le serveur départage aussi les pages d'un même dossier publié par leur seul nom.
    return [fullPath, `${note.folderConfig.id}\n${slug}`];
  };
  const takenAddresses = new Set(params.notes.flatMap(addressesOf));
  const publishedPaths = new Set(params.notes.map((note) => note.vaultPath));

  for (const basePath of new Set(params.basePaths.filter(Boolean))) {
    params.cancellation?.throwIfCancelled();
    const fail = (reason: BaseFailureReason): void => {
      result.failures.push({ basePath, reason });
      params.logger.warn('Base left out of the publication', { basePath, reason });
    };
    const warn = (reason: BaseWarning): void => {
      result.warnings.push({ basePath, reason });
    };

    const folder = locateBaseFolder(basePath, params.routeTree, params.vpsId);
    if (!folder) {
      fail('not-published-folder');
      continue;
    }

    let document: unknown;
    try {
      document = await params.readBaseDocument(basePath);
    } catch (error) {
      fail(error instanceof BaseNotFoundError ? 'missing' : 'read');
      continue;
    }
    const definitions = buildExportDefinitions(document, BASE_EXPORT_VIEW_TYPE);
    if (!definitions) {
      fail('format');
      continue;
    }
    if (definitions.views.length === 0) {
      fail('no-table-view');
      continue;
    }

    const views: BaseView[] = [];
    let failure: BaseFailureReason | undefined;
    for (const definition of definitions.views) {
      const extracted = await extractBaseView(params.host, definition.definition, basePath, {
        ...params.extraction,
        cancellation: params.cancellation,
      });
      if (!extracted.ok) {
        failure = extracted.reason;
        break;
      }
      views.push({
        ...extracted.view,
        name: definition.viewName,
        limit: definition.limit,
        groupProperty: definition.groupProperty,
      });
    }
    if (failure) {
      fail(failure);
      continue;
    }

    const { content, hasErrorValue } = buildBasePage(views, {
      publishedPaths,
      excludedPropertyKeys: params.excludedPropertyKeys,
      excludedTags: params.excludedTags,
      cleanupRules: params.cleanupRules.filter(
        (rule) => !folder.folderConfig.ignoredCleanupRuleIds.includes(rule.id)
      ),
      resolveLink: params.resolveLink,
    });
    const fileName = basePath.split('/').pop() ?? basePath;
    const draft: PublishableNote = {
      noteId: params.generateId(),
      title: fileName.replace(/\.base$/i, ''),
      vaultPath: basePath,
      relativePath: folder.relativePath,
      content,
      frontmatter: { flat: {}, nested: {}, tags: [] },
      folderConfig: {
        ...folder.folderConfig,
        // Les règles sont déjà appliquées à chaque valeur : pas une seconde fois sur le HTML.
        ignoredCleanupRuleIds: params.cleanupRules.map((rule) => rule.id),
      },
      routing: { slug: '', path: '', routeBase: folder.folderConfig.routeBase, fullPath: basePath },
      publishedAt: new Date(),
      eligibility: { isPublishable: true },
    };

    const addresses = addressesOf(draft);
    if (addresses.some((address) => takenAddresses.has(address))) {
      fail('route-taken');
      continue;
    }
    addresses.forEach((address) => takenAddresses.add(address));
    // Comme pour les notes, le serveur calcule la route : la page part sans.
    result.pages.push(draft);
    if (hasErrorValue) warn('error-value');
    if (definitions.skippedViews.length) warn('view-skipped');
    if (params.host.versionStatus() === 'newer') warn('newer-version');
  }

  return result;
}
