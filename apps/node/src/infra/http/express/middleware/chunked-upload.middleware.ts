import {
  type ChunkAssemblerLimits,
  ChunkAssemblerService,
  ChunkUploadRejectedError,
} from '@core-application/publishing/services/chunk-assembler.service';
import { type LoggerPort } from '@core-domain';
import type { ChunkedData } from '@core-domain/entities/chunked-data';
import { type NextFunction, type Request, type Response } from 'express';

import { NodeCompressionAdapter } from '../../../compression/node-compression.adapter';
import { NodeEncodingAdapter } from '../../../compression/node-encoding.adapter';
import { EnvConfig } from '../../../config/env-config';

/** The only routes that take chunked uploads; the endpoint prefixes the uploadId. */
const UPLOAD_ROUTE = /^\/session\/([^/]+)\/(notes|assets)\/upload\/?$/;

const limitsFromEnv = (): ChunkAssemblerLimits => ({
  maxChunksPerUpload: EnvConfig.uploadMaxChunksPerUpload(),
  maxBytesPerUpload: EnvConfig.uploadMaxBytesPerUpload(),
  maxInflightBytesPerSession: EnvConfig.uploadMaxInflightBytesPerSession(),
  maxInflightBytesTotal: EnvConfig.uploadMaxInflightBytesTotal(),
  maxDecompressedBytes: EnvConfig.uploadMaxDecompressedBytes(),
});

/**
 * Express middleware to handle chunked compressed uploads
 * Delegates to ChunkAssemblerService from core-application
 * Infrastructure layer - adapts Express to business logic
 */
export class ChunkedUploadMiddleware {
  private readonly assembler: ChunkAssemblerService;

  constructor(
    private readonly logger?: LoggerPort,
    limits: ChunkAssemblerLimits = limitsFromEnv()
  ) {
    // Initialize dependencies (infrastructure adapters)
    const compression = new NodeCompressionAdapter();
    const encoding = new NodeEncodingAdapter();

    // Initialize chunk assembler service from core-application
    this.assembler = new ChunkAssemblerService(compression, encoding, logger, {
      cleanupIntervalMs: 60000, // 1 minute
      chunkExpirationMs: 600000, // 10 minutes
      limits,
    });
  }

  /**
   * Express middleware to handle chunked requests
   */
  handle = () => {
    return (req: Request, res: Response, next: NextFunction): void => {
      // Check if this is a chunked upload request
      if (!this.assembler.isChunkedData(req.body)) {
        next();
        return;
      }

      const chunk = req.body as ChunkedData;
      const { uploadId, chunkIndex, totalChunks } = chunk.metadata;

      this.logger?.debug('Received chunk', {
        uploadId,
        chunkIndex,
        totalChunks,
      });

      const route = UPLOAD_ROUTE.exec(req.path);
      if (!route) {
        res.status(400).json({
          status: 'invalid_chunk',
          message: 'Chunked uploads are only accepted on notes and assets upload routes',
        });
        return;
      }
      const [, sessionId, endpoint] = route;

      void this.receive(chunk, { sessionId, endpoint }, req, res, next);
    };
  };

  private async receive(
    chunk: ChunkedData,
    scope: { sessionId: string; endpoint: string },
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    const { uploadId, chunkIndex, totalChunks } = chunk.metadata;
    try {
      await this.assembler.storeChunk(chunk, scope);

      // Check if all chunks received
      if (!this.assembler.allChunksReceived(uploadId)) {
        const received = this.assembler.getReceivedCount(uploadId);
        this.logger?.debug('Waiting for more chunks', { uploadId, received, total: totalChunks });

        res.status(202).json({
          status: 'chunk_received',
          uploadId,
          chunkIndex,
          totalChunks,
          received,
        });
        return;
      }

      // All chunks received - assemble and decompress (the store is dropped either way)
      this.logger?.debug('All chunks received, assembling', { uploadId });
      req.body = await this.assembler.assembleAndDecompress(uploadId);
      // The route acknowledges the batch under this id once it is processed (resumable upload).
      res.locals.uploadId = uploadId;
      this.logger?.debug('Upload reassembled successfully', { uploadId });
    } catch (error) {
      if (error instanceof ChunkUploadRejectedError) {
        this.logger?.warn('Chunk rejected', { uploadId, reason: error.reason });
        res.status(error.reason === 'too_large' ? 413 : 400).json({
          status: error.reason === 'too_large' ? 'upload_too_large' : 'invalid_chunk',
          message: error.message,
        });
        return;
      }
      this.logger?.error('Error assembling/decompressing', { error });
      res.status(500).json({
        status: 'error',
        message: error instanceof Error ? error.message : 'Unknown error',
      });
      return;
    }

    // Continue to next middleware with reconstructed data
    next();
  }

  /**
   * Stop cleanup interval (for graceful shutdown)
   */
  shutdown(): void {
    this.assembler.shutdown();
    this.logger?.debug('ChunkedUploadMiddleware shutdown complete');
  }
}
