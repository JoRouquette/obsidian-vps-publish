import type { BaseView } from '@core-domain/entities/base-view';
import { buildExcludedKeySet } from '@core-domain/utils/frontmatter-exclusion.utils';
import { normalizePropertyKey } from '@core-domain/utils/string.utils';

export interface FilterBaseViewOptions {
  publishedPaths: ReadonlySet<string>;
  excludedPropertyKeys: readonly string[];
}

/** Colonnes qui écriraient un chemin du vault sur le site. */
const VAULT_PATH_COLUMNS = new Set(['file.path', 'file.folder']);

/**
 * Retire d'une vue les lignes non publiées et les propriétés exclues, puis applique la limite.
 * L'ordre reçu d'Obsidian est conservé.
 */
export function filterBaseView(view: BaseView, options: FilterBaseViewOptions): BaseView {
  const excluded = buildExcludedKeySet(options.excludedPropertyKeys);
  const isExcluded = (propertyId: string): boolean => {
    const [source, ...rest] = propertyId.split('.');
    const key = rest.join('.');
    const isFrontmatter =
      source === 'note' || (source === 'file' && (key === 'tags' || key === 'aliases'));
    return isFrontmatter && excluded.has(normalizePropertyKey(key));
  };

  const keptColumns = view.columns
    .map((column, index) => ({ column, index }))
    .filter(({ column }) => !VAULT_PATH_COLUMNS.has(column.id) && !isExcluded(column.id));

  const published = view.rows.filter((row) => options.publishedPaths.has(row.path));
  const limited = view.limit && view.limit > 0 ? published.slice(0, view.limit) : published;
  const rows = limited.map((row) => ({
    path: row.path,
    cells: keptColumns.map(({ index }) => row.cells[index]),
  }));

  const result: BaseView = {
    name: view.name,
    columns: keptColumns.map(({ column }) => column),
    rows,
    limit: view.limit,
  };

  // Sans propriété lisible, on ne sait pas ce que les clés écriraient : pas de groupes.
  const groupProperty = view.groupProperty;
  if (
    view.groups &&
    groupProperty &&
    !VAULT_PATH_COLUMNS.has(groupProperty) &&
    !isExcluded(groupProperty)
  ) {
    const keptPaths = new Set(rows.map((row) => row.path));
    result.groupProperty = groupProperty;
    result.groups = view.groups
      .map((group) => ({
        key: group.key,
        rowPaths: group.rowPaths.filter((path) => keptPaths.has(path)),
      }))
      .filter((group) => group.rowPaths.length > 0);
  }

  return result;
}
