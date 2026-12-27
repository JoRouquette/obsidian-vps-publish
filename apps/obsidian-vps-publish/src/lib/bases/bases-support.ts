import type { VpsConfig } from '@core-domain/entities/vps-config';
import { requireApiVersion } from 'obsidian';

import type { PluginSettings } from '../settings/plugin-settings.type';

/** Première version d'Obsidian sur laquelle la publication des bases a été vérifiée. */
export const MIN_BASES_OBSIDIAN_VERSION = '1.16.2';

/** Le plugin reste installable plus bas : seule la publication des bases en dépend. */
export function areBasesSupported(): boolean {
  return requireApiVersion(MIN_BASES_OBSIDIAN_VERSION);
}

/** La liste des bases ne se montre que si elles peuvent être publiées. */
export function areBasesShown(settings: Pick<PluginSettings, 'enableBases'>): boolean {
  return settings.enableBases === true && areBasesSupported();
}

/**
 * La version n'est pas testée ici : des réglages synchronisés peuvent activer les bases sur un
 * Obsidian trop ancien, et chacune doit alors être signalée dans le rapport.
 */
export function basePathsToPublish(
  settings: Pick<PluginSettings, 'enableBases'>,
  vps: Pick<VpsConfig, 'bases'>
): string[] {
  return settings.enableBases === true ? (vps.bases ?? []) : [];
}
