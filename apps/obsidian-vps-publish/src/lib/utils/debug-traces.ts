import type { PluginSettings } from '../settings/plugin-settings.type';

export interface DebugTraces {
  performance: boolean;
  backgroundThrottle: boolean;
}

/**
 * Traces of one publication. The debug command forces them for its run only: writing them
 * into the settings would overwrite, or save to disk, a choice that the user did not make.
 */
export function resolveDebugTraces(
  settings: Pick<PluginSettings, 'enablePerformanceDebug' | 'enableBackgroundThrottleDebug'>,
  forced = false
): DebugTraces {
  return {
    performance: forced || (settings.enablePerformanceDebug ?? false),
    backgroundThrottle: forced || (settings.enableBackgroundThrottleDebug ?? false),
  };
}
