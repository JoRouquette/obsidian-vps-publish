import type { LoggerPort } from '@core-domain';

export type KeyedMutexOptions = {
  /** Wait, in milliseconds, after which a task still waiting for a held lock is logged once. */
  warnAfterMs?: number;
  logger?: LoggerPort;
};

/**
 * Runs asynchronous tasks one after the other for a given key, in call order.
 * Tasks of different keys do not wait for each other.
 *
 * In-process only: it serializes the calls one API instance receives for a session
 * (finish, notes upload, assets bookkeeping), which is how the plugin talks to it.
 *
 * With `warnAfterMs` and `logger`, a task that waits longer than `warnAfterMs` for a held
 * lock logs one warning. The task is never cancelled: it still runs once the lock is free.
 */
export class KeyedMutex {
  private readonly tails = new Map<string, Promise<unknown>>();

  constructor(private readonly options: KeyedMutexOptions = {}) {}

  /** Number of keys that currently have a task running or waiting. */
  get size(): number {
    return this.tails.size;
  }

  /** True while a task of `key` is running or waiting. */
  isLocked(key: string): boolean {
    return this.tails.has(key);
  }

  async run<T>(key: string, task: () => Promise<T>): Promise<T> {
    const held = this.tails.get(key);
    const previous = held ?? Promise.resolve();
    const stopWatch = held ? this.watchWait(key) : undefined;
    const start = stopWatch
      ? () => {
          stopWatch();
          return task();
        }
      : task;
    const result = previous.then(start, start);
    const tail = result.catch(() => undefined);
    this.tails.set(key, tail);

    try {
      return await result;
    } finally {
      if (this.tails.get(key) === tail) {
        this.tails.delete(key);
      }
    }
  }

  /** Arms the long-wait warning of one waiting task; returns the function that disarms it. */
  private watchWait(key: string): (() => void) | undefined {
    const { warnAfterMs, logger } = this.options;
    if (!logger || warnAfterMs === undefined || !(warnAfterMs > 0)) return undefined;

    const waitStart = Date.now();
    const timer = setTimeout(() => {
      logger.warn('Session operation still waiting for the session lock', {
        key,
        waitedMs: Date.now() - waitStart,
      });
    }, warnAfterMs);
    if (timer.unref) {
      timer.unref();
    }
    return () => clearTimeout(timer);
  }
}
