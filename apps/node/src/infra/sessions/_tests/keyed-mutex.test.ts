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
});
