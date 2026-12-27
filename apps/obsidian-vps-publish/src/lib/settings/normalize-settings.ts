import type { RouteNode } from '@core-domain/entities/route-node';
import { VpsConfigInvariants } from '@core-domain/entities/vps-config';
import type { LoggerPort } from '@core-domain/ports/logger-port';

import { DEFAULT_LOGGER_LEVEL } from '../constants/default-logger-level.constant';
import type { PluginSettings } from './plugin-settings.type';

export function normalizeSettings(settings: PluginSettings, logger?: LoggerPort): void {
  logger?.debug('Normalizing settings...');

  // Ensure vpsConfigs is an array
  if (!Array.isArray(settings.vpsConfigs)) {
    logger?.warn('settings.vpsConfigs was not an array, resetting.');
    settings.vpsConfigs = [];
  }

  // Apply domain invariants
  try {
    VpsConfigInvariants.validateMinimumVps(settings.vpsConfigs);
  } catch (e) {
    logger?.error('VPS invariant violation, creating default VPS', { error: e });
    settings.vpsConfigs = [createDefaultVps()];
  }

  // Validate each VPS
  settings.vpsConfigs.forEach((vps, index) => {
    try {
      VpsConfigInvariants.validateMinimumFolders(vps);
      VpsConfigInvariants.validateUniqueName(settings.vpsConfigs, vps.name, vps.id);
      VpsConfigInvariants.validateUniqueUrl(settings.vpsConfigs, vps.baseUrl, vps.id);
    } catch (e) {
      logger?.error(`VPS #${index} validation failed`, { error: e });
    }

    // Ensure arrays exist
    if (!Array.isArray(vps.ignoreRules)) {
      vps.ignoreRules = [];
    }
    if (!Array.isArray(vps.cleanupRules)) {
      vps.cleanupRules = [];
    }
    if (vps.bases !== undefined) {
      vps.bases = Array.isArray(vps.bases)
        ? vps.bases.filter((path) => typeof path === 'string')
        : [];
    }
    // Fix the VPS: at least the root route
    if (!vps.routeTree || !Array.isArray(vps.routeTree.roots) || vps.routeTree.roots.length === 0) {
      vps.routeTree = { roots: [createDefaultRootRoute()] };
    }
  });

  // Normalize global settings
  if (!settings.assetsFolder) {
    logger?.debug('No assetsFolder found, setting default "assets".');
    settings.assetsFolder = 'assets';
  }

  if (!Array.isArray(settings.frontmatterKeysToExclude)) {
    logger?.debug('frontmatterKeysToExclude not set, defaulting to empty array.');
    settings.frontmatterKeysToExclude = [];
  }

  if (!Array.isArray(settings.frontmatterTagsToExclude)) {
    logger?.debug('frontmatterTagsToExclude not set, defaulting to empty array.');
    settings.frontmatterTagsToExclude = [];
  }

  if (settings.enableAssetsVaultFallback == null) {
    logger?.debug('enableAssetsVaultFallback not set, defaulting to true.');
    settings.enableAssetsVaultFallback = true;
  }

  if (!Array.isArray(settings.calloutStylePaths)) {
    logger?.debug('calloutStylePaths not set, defaulting to empty array.');
    settings.calloutStylePaths = [];
  }

  if (settings.logLevel == null) {
    settings.logLevel = DEFAULT_LOGGER_LEVEL;
  }

  logger?.debug('Settings normalized successfully');
}

function createDefaultVps(): PluginSettings['vpsConfigs'][0] {
  const vpsId = `vps-${Date.now()}`;
  return {
    id: vpsId,
    name: 'VPS',
    baseUrl: '',
    apiKey: '',
    ignoreRules: [],
    cleanupRules: [],
    routeTree: {
      roots: [createDefaultRootRoute()],
    },
  };
}

/** Empty root route ("/") of a new VPS. It publishes nothing until a vault folder is mapped on the routes page. */
export function createDefaultRootRoute(): RouteNode {
  return {
    id: `folder-${Date.now()}`,
    segment: '',
    ignoredCleanupRuleIds: [],
  };
}
