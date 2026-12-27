import type { PublishableNote } from '@core-domain/entities/publishable-note';

import type { BuildBasePagesResult } from './build-base-pages';

/**
 * Réunit notes et pages de bases. Le serveur retire toute page absente de `vaultPaths` :
 * une base inchangée doit y figurer, une base en échec non.
 */
export function assemblePages(
  notes: readonly PublishableNote[],
  bases: Pick<BuildBasePagesResult, 'pages' | 'failures'>
): { pages: PublishableNote[]; vaultPaths: string[]; nothingToPublish: boolean } {
  const pages = [...notes, ...bases.pages];
  return {
    pages,
    vaultPaths: pages.map((page) => page.vaultPath),
    // Une base en échec doit quitter le site, même sans rien d'autre à envoyer.
    nothingToPublish: pages.length === 0 && bases.failures.length === 0,
  };
}
