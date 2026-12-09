import type { LoggerPort } from '@core-domain';

import { KeyedMutex } from '../keyed-mutex';

describe('KeyedMutex', () => {
  const tick = () => new Promise((resolve) => setTimeout(resolve, 5));

  it('runs the tasks of one key one after the other, in call order', async () => {
    const mutex = new KeyedMutex();
    const order: string[] = [];
    let running = 0;
    let maxRunning = 0;

    const task = (name: string) => async () => {
      running++;
      maxRunning = Math.max(maxRunning, running);
      order.push(`start-${name}`);
      await tick();
      order.push(`end-${name}`);
      running--;
      return name;
    };

    const results = await Promise.all([
      mutex.run('s1', task('a')),
      mutex.run('s1', task('b')),
      mutex.run('s1', task('c')),
    ]);

    expect(results).toEqual(['a', 'b', 'c']);
    expect(maxRunning).toBe(1);
    expect(order).toEqual(['start-a', 'end-a', 'start-b', 'end-b', 'start-c', 'end-c']);
  });

  it('does not block other keys', async () => {
    const mutex = new KeyedMutex();
    let releaseFirst!: () => void;
    const first = mutex.run('s1', () => new Promise<void>((resolve) => (releaseFirst = resolve)));

    await expect(mutex.run('s2', async () => 'free')).resolves.toBe('free');

    releaseFirst();
    await first;
  });

  it('keeps going after a task fails and forwards the error to its caller', async () => {
    const mutex = new KeyedMutex();

    const failing = mutex.run('s1', async () => {
      throw new Error('boom');
    });
    const next = mutex.run('s1', async () => 'ok');

    await expect(failing).rejects.toThrow('boom');
    await expect(next).resolves.toBe('ok');
  });

  it('forgets a key once its queue is empty', async () => {
    const mutex = new KeyedMutex();

    await mutex.run('s1', async () => undefined);

    expect(mutex.size).toBe(0);
  });

  describe('isLocked', () => {
    it('returns false for a key that never had a task', () => {
      const mutex = new KeyedMutex();

      expect(mutex.isLocked('s1')).toBe(false);
    });

    it('returns true while a task of the key runs, and false once it is done', async () => {
      const mutex = new KeyedMutex();
      let release!: () => void;
      const running = mutex.run('s1', () => new Promise<void>((resolve) => (release = resolve)));
      // The task starts one microtask after run(): wait for it so that release is assigned.
      await tick();

      expect(mutex.isLocked('s1')).toBe(true);
      expect(mutex.isLocked('s2')).toBe(false);

      release();
      await running;

      expect(mutex.isLocked('s1')).toBe(false);
    });

    it('stays true until the last queued task of the key is done', async () => {
      const mutex = new KeyedMutex();
      let releaseFirst!: () => void;
      let releaseSecond!: () => void;
      const first = mutex.run('s1', () => new Promise<void>((resolve) => (releaseFirst = resolve)));
      const second = mutex.run(
        's1',
        () => new Promise<void>((resolve) => (releaseSecond = resolve))
      );
      // The first task starts one microtask after run(): wait for it so that releaseFirst is assigned.
      await tick();

      releaseFirst();
      await first;
      await tick();

      expect(mutex.isLocked('s1')).toBe(true);

      releaseSecond();
      await second;

      expect(mutex.isLocked('s1')).toBe(false);
    });

    it('returns false once a failing task of the key is settled', async () => {
      const mutex = new KeyedMutex();

      await expect(
        mutex.run('s1', async () => {
          throw new Error('boom');
        })
      ).rejects.toThrow('boom');

      expect(mutex.isLocked('s1')).toBe(false);
    });
  });

  describe('warning on a long wait for a held lock', () => {
    const WARN_AFTER_MS = 1000;

    const makeLogger = () => {
      const warn = jest.fn();
      const logger = {
        warn,
        debug: jest.fn(),
        info: jest.fn(),
        error: jest.fn(),
        child: jest.fn(),
      } as unknown as LoggerPort;
      return { logger, warn };
    };

    /** Takes the lock on `key` until `release` is called. */
    const hold = (mutex: KeyedMutex, key: string) => {
      let release!: () => void;
      const gate = new Promise<void>((resolve) => (release = resolve));
      const done = mutex.run(key, () => gate);
      return { done, release: () => release() };
    };

    beforeEach(() => {
      jest.useFakeTimers();
    });

    afterEach(() => {
      jest.clearAllTimers();
      jest.useRealTimers();
      jest.restoreAllMocks();
    });

    it('warns once, with the key and the wait duration, when a task waits past the threshold', async () => {
      const { logger, warn } = makeLogger();
      const mutex = new KeyedMutex({ warnAfterMs: WARN_AFTER_MS, logger });
      const first = hold(mutex, 's1');
      const second = mutex.run('s1', async () => 'second');

      await jest.advanceTimersByTimeAsync(WARN_AFTER_MS + 500);

      expect(warn).toHaveBeenCalledTimes(1);
      const [message, meta] = warn.mock.calls[0] as [string, Record<string, unknown>];
      expect(typeof message).toBe('string');
      expect(meta).toEqual(expect.objectContaining({ key: 's1' }));
      expect(
        Object.entries(meta).some(
          ([name, value]) => name !== 'key' && typeof value === 'number' && value >= WARN_AFTER_MS
        )
      ).toBe(true);

      // No repetition while the task keeps waiting.
      await jest.advanceTimersByTimeAsync(WARN_AFTER_MS * 10);
      expect(warn).toHaveBeenCalledTimes(1);

      first.release();
      await first.done;
      await expect(second).resolves.toBe('second');
    });

    it('does not warn when the wait stays under the threshold', async () => {
      const { logger, warn } = makeLogger();
      const mutex = new KeyedMutex({ warnAfterMs: WARN_AFTER_MS, logger });
      const first = hold(mutex, 's1');
      const second = mutex.run('s1', async () => 'second');

      await jest.advanceTimersByTimeAsync(WARN_AFTER_MS / 2);
      first.release();
      await first.done;
      await expect(second).resolves.toBe('second');

      await jest.advanceTimersByTimeAsync(WARN_AFTER_MS * 10);
      expect(warn).not.toHaveBeenCalled();
    });

    it('does not warn for a task that takes a free lock, however long it runs', async () => {
      const { logger, warn } = makeLogger();
      const mutex = new KeyedMutex({ warnAfterMs: WARN_AFTER_MS, logger });
      const only = hold(mutex, 's1');

      await jest.advanceTimersByTimeAsync(WARN_AFTER_MS * 10);
      only.release();
      await only.done;

      expect(warn).not.toHaveBeenCalled();
    });

    it('still runs the waiting task after the warning and returns its value', async () => {
      const { logger, warn } = makeLogger();
      const mutex = new KeyedMutex({ warnAfterMs: WARN_AFTER_MS, logger });
      const first = hold(mutex, 's1');
      const task = jest.fn(async () => 42);
      const second = mutex.run('s1', task);

      await jest.advanceTimersByTimeAsync(WARN_AFTER_MS * 3);
      expect(warn).toHaveBeenCalledTimes(1);
      expect(task).not.toHaveBeenCalled();

      first.release();
      await first.done;

      await expect(second).resolves.toBe(42);
      expect(task).toHaveBeenCalledTimes(1);
    });

    it('forwards the error of a waiting task that fails after the warning', async () => {
      const { logger, warn } = makeLogger();
      const mutex = new KeyedMutex({ warnAfterMs: WARN_AFTER_MS, logger });
      const first = hold(mutex, 's1');
      const second = mutex.run('s1', async () => {
        throw new Error('late boom');
      });
      const assertion = expect(second).rejects.toThrow('late boom');

      await jest.advanceTimersByTimeAsync(WARN_AFTER_MS * 3);
      expect(warn).toHaveBeenCalledTimes(1);

      first.release();
      await first.done;
      await assertion;
    });

    it('does not make different keys wait for each other, so it does not warn', async () => {
      const { logger, warn } = makeLogger();
      const mutex = new KeyedMutex({ warnAfterMs: WARN_AFTER_MS, logger });
      const a = hold(mutex, 's1');
      const b = hold(mutex, 's2');

      await jest.advanceTimersByTimeAsync(WARN_AFTER_MS * 10);
      a.release();
      b.release();
      await Promise.all([a.done, b.done]);

      expect(warn).not.toHaveBeenCalled();
    });

    it('works without options and logs nothing', async () => {
      const consoleWarn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
      const mutex = new KeyedMutex();
      const first = hold(mutex, 's1');
      const second = mutex.run('s1', async () => 'second');

      await jest.advanceTimersByTimeAsync(60_000);
      first.release();
      await first.done;

      await expect(second).resolves.toBe('second');
      expect(consoleWarn).not.toHaveBeenCalled();
      expect(jest.getTimerCount()).toBe(0);
    });

    it('leaves no timer pending once the tasks are done', async () => {
      const { logger } = makeLogger();
      const mutex = new KeyedMutex({ warnAfterMs: WARN_AFTER_MS, logger });

      // Released under the threshold: the timer must be cleared, not left to fire.
      const first = hold(mutex, 's1');
      const second = mutex.run('s1', async () => 'second');
      await jest.advanceTimersByTimeAsync(WARN_AFTER_MS / 2);
      first.release();
      await first.done;
      await second;
      expect(jest.getTimerCount()).toBe(0);

      // Released past the threshold: nothing left either.
      const third = hold(mutex, 's1');
      const fourth = mutex.run('s1', async () => 'fourth');
      await jest.advanceTimersByTimeAsync(WARN_AFTER_MS * 2);
      third.release();
      await third.done;
      await fourth;
      expect(jest.getTimerCount()).toBe(0);
      expect(mutex.size).toBe(0);
    });
  });
});
