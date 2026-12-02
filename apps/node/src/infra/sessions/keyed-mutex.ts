/**
 * Runs asynchronous tasks one after the other for a given key, in call order.
 * Tasks of different keys do not wait for each other.
 *
 * In-process only: it serializes the calls one API instance receives for a session
 * (finish, notes upload, assets bookkeeping), which is how the plugin talks to it.
 */
export class KeyedMutex {
  private readonly tails = new Map<string, Promise<unknown>>();

  /** Number of keys that currently have a task running or waiting. */
  get size(): number {
    return this.tails.size;
  }

  async run<T>(key: string, task: () => Promise<T>): Promise<T> {
    const previous = this.tails.get(key) ?? Promise.resolve();
    const result = previous.then(task, task);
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
}
