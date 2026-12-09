import { gzipSync } from 'node:zlib';

import { DecompressedSizeExceededError } from '@core-domain/ports/compression-port';

import { NodeCompressionAdapter } from '../node-compression.adapter';

const MiB = 1024 * 1024;
// 64 MiB of zeros compress to about 64 KiB: a highly compressed archive.
const bomb = gzipSync(Buffer.alloc(64 * MiB));

describe('NodeCompressionAdapter', () => {
  const adapter = new NodeCompressionAdapter();

  it('round-trips a normal payload under the limit', async () => {
    const text = JSON.stringify({ notes: ['é', 'a'.repeat(1000)] });
    const compressed = await adapter.compress(text, 6);
    await expect(adapter.decompress(compressed, { maxBytes: MiB })).resolves.toBe(text);
    await expect(adapter.decompress(compressed)).resolves.toBe(text);
  });

  it('refuses an archive whose output exceeds maxBytes without blocking the event loop', async () => {
    let ticks = 0;
    let running = true;
    const tick = () => {
      ticks++;
      if (running) setImmediate(tick);
    };
    setImmediate(tick);

    try {
      await expect(adapter.decompress(bomb, { maxBytes: MiB })).rejects.toBeInstanceOf(
        DecompressedSizeExceededError
      );
    } finally {
      running = false;
    }
    // A synchronous gunzip would settle before any setImmediate callback runs.
    expect(ticks).toBeGreaterThan(0);
  });

  it('treats maxBytes 0 as no limit', async () => {
    const small = gzipSync(Buffer.alloc(2 * MiB, 'a'));
    await expect(adapter.decompress(small, { maxBytes: 0 })).resolves.toHaveLength(2 * MiB);
  });

  it('rejects corrupt data with a plain error', async () => {
    await expect(adapter.decompress(new Uint8Array([1, 2, 3]))).rejects.not.toBeInstanceOf(
      DecompressedSizeExceededError
    );
  });
});
