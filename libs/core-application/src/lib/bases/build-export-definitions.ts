import { isRecord } from './is-record';

export interface BaseExportDefinition {
  viewName: string;
  limit?: number;
  groupProperty?: string;
  /** Base réduite à cette vue, sans limite, à rendre en mémoire. */
  definition: Record<string, unknown>;
}

export interface BaseExportDefinitions {
  views: BaseExportDefinition[];
  /** Noms des vues qui ne sont pas des tables. */
  skippedViews: string[];
}

export const EXPORT_VIEW_NAME_PREFIX = 'Export VPS - ';

/** Lit le contenu d'un `.base` déjà décodé. Rend `null` si le format n'est pas reconnu. */
export function buildExportDefinitions(
  document: unknown,
  exportViewType: string
): BaseExportDefinitions | null {
  if (!isRecord(document) || !Array.isArray(document['views'])) return null;

  const result: BaseExportDefinitions = { views: [], skippedViews: [] };
  for (const [index, view] of document['views'].entries()) {
    if (!isRecord(view)) return null;
    const viewName =
      typeof view['name'] === 'string' && view['name'] ? view['name'] : `${index + 1}`;
    if (view['type'] !== 'table') {
      result.skippedViews.push(viewName);
      continue;
    }

    const { limit, ...kept } = view;
    result.views.push({
      viewName,
      limit: typeof limit === 'number' && limit > 0 ? limit : undefined,
      groupProperty: readGroupProperty(view['groupBy']),
      definition: {
        ...document,
        views: [{ ...kept, type: exportViewType, name: `${EXPORT_VIEW_NAME_PREFIX}${viewName}` }],
      },
    });
  }
  return result;
}

function readGroupProperty(groupBy: unknown): string | undefined {
  const property = isRecord(groupBy) ? groupBy['property'] : groupBy;
  if (typeof property !== 'string' || !property) return undefined;
  return /^(note|file|formula)\./.test(property) ? property : `note.${property}`;
}
