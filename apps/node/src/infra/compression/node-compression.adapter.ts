import { promisify } from 'node:util';
import { gunzip, gzipSync } from 'node:zlib';

import {
  type CompressionPort,
  DecompressedSizeExceededError,
} from '@core-domain/ports/compression-port';

const gunzipAsync = promisify(gunzip);

/**
 * Node.js compression adapter using native zlib
 * Infrastructure layer - implements CompressionPort
 */
export class NodeCompressionAdapter implements CompressionPort {
  async compress(data: string, level: number): Promise<Uint8Array> {
    const buffer = Buffer.from(data, 'utf-8');
    // zlib level: 0-9 (0=no compression, 9=max compression)
    const compressed = gzipSync(buffer, { level: Math.max(0, Math.min(9, level)) });
    return new Uint8Array(compressed);
  }

  /** Asynchronous (zlib thread pool), so a large archive does not block the event loop. */
  async decompress(data: Uint8Array, options: { maxBytes?: number } = {}): Promise<string> {
    const maxBytes = options.maxBytes ?? 0;
    try {
      const decompressed = await gunzipAsync(
        Buffer.from(data),
        maxBytes > 0 ? { maxOutputLength: maxBytes } : {}
      );
      return decompressed.toString('utf-8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ERR_BUFFER_TOO_LARGE') {
        throw new DecompressedSizeExceededError(maxBytes);
      }
      throw error;
    }
  }
}
