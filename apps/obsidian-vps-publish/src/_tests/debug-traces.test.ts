import { resolveDebugTraces } from '../lib/utils/debug-traces';

describe('resolveDebugTraces', () => {
  it('follows the settings, off when they were never set', () => {
    expect(resolveDebugTraces({})).toEqual({ performance: false, backgroundThrottle: false });
    expect(resolveDebugTraces({ enableBackgroundThrottleDebug: true })).toEqual({
      performance: false,
      backgroundThrottle: true,
    });
  });

  it('forces both traces for one run without touching the settings', () => {
    const settings = { enablePerformanceDebug: false, enableBackgroundThrottleDebug: false };

    expect(resolveDebugTraces(settings, true)).toEqual({
      performance: true,
      backgroundThrottle: true,
    });
    expect(settings).toEqual({
      enablePerformanceDebug: false,
      enableBackgroundThrottleDebug: false,
    });
  });
});
