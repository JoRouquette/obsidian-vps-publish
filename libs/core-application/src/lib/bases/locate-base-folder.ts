import type { FolderConfig } from '@core-domain/entities/folder-config';
import type { RouteNode, RouteTreeConfig } from '@core-domain/entities/route-node';

/**
 * Dossier publié qui contient la base : le plus profond s'il y en a plusieurs.
 * La route se compose comme à la collecte des notes.
 */
export function locateBaseFolder(
  basePath: string,
  routeTree: RouteTreeConfig,
  vpsId: string
): { folderConfig: FolderConfig; relativePath: string } | null {
  let best: FolderConfig | null = null;

  const visit = (node: RouteNode, parentRoute: string): void => {
    const routeBase = parentRoute ? `${parentRoute}/${node.segment}` : `/${node.segment}`;
    const folder = node.vaultFolder?.trim().replace(/\/+$/, '');
    if (folder && basePath.startsWith(`${folder}/`)) {
      if (!best || folder.length > best.vaultFolder.length) {
        best = {
          id: node.id,
          vpsId,
          vaultFolder: folder,
          routeBase,
          displayName: node.displayName,
          flattenTree: node.flattenTree,
          ignoredCleanupRuleIds: node.ignoredCleanupRuleIds || [],
        };
      }
    }
    node.children?.forEach((child) => visit(child, routeBase));
  };
  routeTree.roots.forEach((root) => visit(root, ''));

  const found = best as FolderConfig | null;
  return found
    ? { folderConfig: found, relativePath: basePath.slice(found.vaultFolder.length + 1) }
    : null;
}
