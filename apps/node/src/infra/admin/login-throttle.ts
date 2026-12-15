export type LoginAttempt =
  | { ok: true; release(failed: boolean): void }
  | { ok: false; retryAfterSeconds: number; blockStarted: boolean };

export interface LoginThrottleOptions {
  maxFailures: number;
  windowMs: number;
  now: () => number;
}

export interface LoginThrottle {
  tryAcquire(): LoginAttempt;
  /** True when it holds no failure inside the window and no attempt in flight: safe to discard. */
  isIdle(): boolean;
}

/**
 * Sliding-window limiter on failed logins. One instance guards one client
 * (see the admin auth controller). In-flight attempts count
 * against the limit so parallel requests cannot all slip through before the
 * first failure is recorded.
 */
export function createLoginThrottle(options: LoginThrottleOptions): LoginThrottle {
  const { maxFailures, windowMs, now } = options;
  const failureTimestamps: number[] = [];
  let attemptsInFlight = 0;
  let blocked = false;

  const dropExpired = (current: number): void => {
    while (failureTimestamps.length > 0 && failureTimestamps[0] <= current - windowMs) {
      failureTimestamps.shift();
    }
  };

  return {
    isIdle(): boolean {
      dropExpired(now());
      return failureTimestamps.length === 0 && attemptsInFlight === 0;
    },
    tryAcquire(): LoginAttempt {
      const current = now();
      dropExpired(current);
      if (failureTimestamps.length + attemptsInFlight >= maxFailures) {
        const blockStarted = !blocked;
        blocked = true;
        // Blocked only by in-flight attempts: a slot frees up as soon as one of them settles.
        const retryAfterSeconds =
          failureTimestamps.length < maxFailures
            ? 1
            : Math.max(1, Math.ceil((failureTimestamps[0] + windowMs - current) / 1000));
        return { ok: false, retryAfterSeconds, blockStarted };
      }

      blocked = false;
      attemptsInFlight++;
      let released = false;
      return {
        ok: true,
        release(failed: boolean): void {
          if (released) {
            return;
          }
          released = true;
          attemptsInFlight--;
          if (failed) {
            failureTimestamps.push(now());
          }
        },
      };
    },
  };
}
