import { locateBaseFolder } from '@core-application';
import type { RouteTreeConfig } from '@core-domain/entities/route-node';

export type BaseEntryStatus = 'empty' | 'ok' | 'missing' | 'outside' | 'duplicate';

export function isPublishableBasePath(
  path: string,
  routeTree: RouteTreeConfig | undefined
): boolean {
  return /\.base$/i.test(path) && !!routeTree && locateBaseFolder(path, routeTree, '') !== null;
}

/** État d'une entrée de la liste, pour la signaler dans les réglages. */
export function baseEntryStatus(
  bases: readonly string[],
  index: number,
  routeTree: RouteTreeConfig | undefined,
  fileExists: (path: string) => boolean
): BaseEntryStatus {
  const path = bases[index];
  if (!path) return 'empty';
  if (bases.indexOf(path) !== index) return 'duplicate';
  if (!fileExists(path)) return 'missing';
  return isPublishableBasePath(path, routeTree) ? 'ok' : 'outside';
}
