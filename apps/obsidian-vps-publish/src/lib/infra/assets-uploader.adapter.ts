import { ChunkedUploadService } from '@core-application/publishing/services/chunked-upload.service';
import { processWithControlledConcurrency } from '@core-application/utils/concurrency.util';
import { ProgressStepId } from '@core-domain/entities/progress-step';
import type { ResolvedAssetFile } from '@core-domain/entities/resolved-asset-file';
import type { AssetHashPort } from '@core-domain/ports/asset-hash-port';
import type { LoggerPort } from '@core-domain/ports/logger-port';
import type { ProgressPort } from '@core-domain/ports/progress-port';
import type { StepProgressManagerPort } from '@core-domain/ports/step-progress-manager-port';
import { type UploaderPort } from '@core-domain/ports/uploader-port';

import { type SessionApiClient } from '../services/session-api.client';
import { processWithConcurrencyControl } from '../utils/async-helpers.util';
import { batchByBytesAsync } from '../utils/batch-by-bytes.util';
import { batchUploadId } from '../utils/batch-upload-id.util';
import type { RejectedAsset } from '../utils/publication-report';
import { BrowserEncodingAdapter } from './browser-encoding.adapter';
import { AssetChunkUploaderAdapter } from './chunk-uploader.adapter';
import { ObsidianCompressionAdapter } from './obsidian-compression.adapter';

type ApiAsset = {
  relativePath: string;
  vaultPath: string;
  fileName: string;
  mimeType: string;
  contentBase64: string;
};

type PreparedAssetUpload = {
  totalAssets: number;
  filteredAssets: ApiAsset[];
  skippedCount: number;
  /** Hashes of the assets skipped because the server already holds them. */
  skippedHashes: string[];
  /** Images skipped because the server holds their optimized version (matched on source hash). */
  skippedImages: { relativePath: string; sourceHash: string }[];
  /** Source assets of the skipped images, to encode them only if the server cannot resolve them. */
  skippedImageSources: Map<string, ResolvedAssetFile>;
  batches: ApiAsset[][];
};

export class AssetsUploaderAdapter implements UploaderPort {
  private readonly _logger: LoggerPort;
  private readonly chunkedUploadService: ChunkedUploadService;
  private readonly concurrencyLimit: number;
  private readonly existingAssetHashes: Set<string>;
  private readonly existingSourceHashes: Set<string>;
  private readonly deduplicationEnabled: boolean;
  private readonly preparedUploadsByAssetList = new WeakMap<
    ResolvedAssetFile[],
    Promise<PreparedAssetUpload>
  >();
  private readonly apiAssetsBySourceAsset = new WeakMap<ResolvedAssetFile, Promise<ApiAsset>>();

  private readonly rejected: RejectedAsset[] = [];

  constructor(
    private readonly sessionClient: SessionApiClient,
    private readonly sessionId: string,
    private readonly assetHasher: AssetHashPort,
    logger: LoggerPort,
    private readonly maxBytesPerRequest: number,
    private readonly progress?: ProgressPort | StepProgressManagerPort,
    concurrencyLimit?: number,
    existingAssetHashes?: string[],
    deduplicationEnabled = true,
    existingSourceHashes?: string[]
  ) {
    this._logger = logger.child({ adapter: 'AssetsUploaderAdapter' });
    this._logger.debug('AssetsUploaderAdapter initialized');
    this.concurrencyLimit = concurrencyLimit || 3; // Default to 3
    this.deduplicationEnabled = deduplicationEnabled;
    this.existingAssetHashes = new Set(
      this.deduplicationEnabled ? (existingAssetHashes ?? []) : []
    );
    this.existingSourceHashes = new Set(
      this.deduplicationEnabled ? (existingSourceHashes ?? []) : []
    );

    if (this.existingAssetHashes.size > 0) {
      this._logger.debug('Client-side deduplication enabled', {
        existingAssetHashesCount: this.existingAssetHashes.size,
      });
    } else if (!this.deduplicationEnabled) {
      this._logger.info('Client-side deduplication disabled for assets upload');
    }

    // Initialize dependencies (infrastructure adapters)
    const compression = new ObsidianCompressionAdapter();
    const encoding = new BrowserEncodingAdapter();

    // Initialize chunked upload service from core-application
    this.chunkedUploadService = new ChunkedUploadService(compression, encoding, this._logger, {
      maxChunkSize: Math.min(maxBytesPerRequest / 2, 5 * 1024 * 1024), // Half of max or 5MB
      maxRequestBytes: maxBytesPerRequest,
      compressionLevel: 6,
      retryAttempts: 3,
    });
  }

  async upload(assets: ResolvedAssetFile[]): Promise<boolean> {
    if (!Array.isArray(assets) || assets.length === 0) {
      this._logger.debug('No assets to upload.');
      return false;
    }

    this._logger.debug('Preparing to upload assets', {
      assetCount: assets.length,
    });
    const uploadPrepStart = performance.now();

    const prepared = await this.getOrPrepareUpload(assets);
    const {
      totalAssets,
      filteredAssets,
      skippedCount,
      batches,
      skippedImages,
      skippedImageSources,
    } = prepared;
    this._logger.debug('Asset upload preparation completed', {
      asset_upload_prep_duration_ms: performance.now() - uploadPrepStart,
      totalAssets,
      filteredAssets: filteredAssets.length,
      skippedAssets: skippedCount,
      batchCount: batches.length,
    });

    this._logger.debug('Uploading assets to session with concurrency=3', {
      batchCount: batches.length,
      assetCount: totalAssets,
    });

    // Batches the server already processed in this session (resumed session) are not resent.
    const acknowledged = new Set(await this.sessionClient.getUploadedBatchIds(this.sessionId));

    // Upload batches in parallel with controlled concurrency
    let batchIndex = 0;
    await processWithControlledConcurrency(
      batches,
      async (batch) => {
        const currentBatchIndex = ++batchIndex;

        // Named after its content: the same batch keeps its id when the session is resumed.
        const uploadId = await batchUploadId('assets', this.sessionId, { assets: batch });
        if (acknowledged.has(uploadId)) {
          this._logger.debug('Assets batch already acknowledged, skipped', { uploadId });
          this.advanceProgress(batch.length);
          return;
        }

        this._logger.debug('Preparing chunked upload for batch', {
          uploadId,
          batchIndex: currentBatchIndex,
          totalBatches: batches.length,
          batchSize: batch.length,
        });

        const chunks = await this.chunkedUploadService.prepareUpload(uploadId, { assets: batch });

        // Create uploader adapter for this session
        const uploader = this.createChunkUploader();

        await this.chunkedUploadService.uploadAll(chunks, uploader, (current, total) => {
          this._logger.debug('Chunk upload progress', {
            uploadId,
            batchIndex: currentBatchIndex,
            current,
            total,
            percentComplete: ((current / total) * 100).toFixed(2),
          });
        });

        this._logger.debug('Assets batch uploaded', {
          batchIndex: currentBatchIndex,
          totalBatches: batches.length,
          batchSize: batch.length,
        });
        this.advanceProgress(batch.length);
      },
      {
        concurrency: this.concurrencyLimit, // Configurable batch concurrency
        yieldEveryN: 1, // yield after each batch
        onProgress: (current, total) => {
          this._logger.debug('Batch upload progress', {
            batchesCompleted: current,
            totalBatches: total,
            percentComplete: ((current / total) * 100).toFixed(1),
          });
        },
      }
    );

    // After the batches: the server stages the published image of each skipped one.
    if (skippedImages.length > 0) {
      const unresolved = await this.sessionClient.registerSkippedImages(
        this.sessionId,
        skippedImages
      );
      // The server lost the optimized image: send the bytes, or the image would leave the site.
      if (unresolved.length > 0) {
        const lost = new Set(unresolved);
        const lostSources = [...lost]
          .map((relativePath) => skippedImageSources.get(relativePath))
          .filter((source): source is ResolvedAssetFile => source !== undefined);
        const fallback = await Promise.all(
          lostSources.map((source) => this.getOrBuildApiAsset(source))
        );
        this._logger.warn('Skipped images unknown to the server, sending them', {
          count: fallback.length,
        });
        await this.uploadFallback(fallback);
      }
    }

    this._logger.debug('Assets upload completed');
    return true;
  }

  /** Files that the server refused to publish. */
  getRejectedAssets(): RejectedAsset[] {
    return [...this.rejected];
  }

  private createChunkUploader(): AssetChunkUploaderAdapter {
    return new AssetChunkUploaderAdapter(this.sessionClient, this.sessionId, (rejected) => {
      this.rejected.push(...rejected);
    });
  }

  /**
   * Retourne le nombre de batchs
   */
  async getBatchInfo(assets: ResolvedAssetFile[]): Promise<{ batchCount: number }> {
    if (!Array.isArray(assets) || assets.length === 0) {
      return { batchCount: 0 };
    }
    const batchInfoStart = performance.now();
    const prepared = await this.getOrPrepareUpload(assets);
    this._logger.debug('Asset batch info computed', {
      asset_batch_info_duration_ms: performance.now() - batchInfoStart,
      assetCount: assets.length,
      batchCount: prepared.batches.length,
    });

    return {
      batchCount: prepared.batches.length,
    };
  }

  private advanceProgress(step: number): void {
    if (!this.progress) return;

    if ('advanceStep' in this.progress) {
      // C'est un StepProgressManagerPort
      this.progress.advanceStep(ProgressStepId.UPLOAD_ASSETS, step);
    } else {
      // C'est un ProgressPort
      this.progress.advance(step);
    }
  }

  private async buildApiAsset(asset: ResolvedAssetFile): Promise<ApiAsset> {
    this._logger.debug('Building API asset', { fileName: asset.fileName });

    const mimeType =
      asset.mimeType ?? this.guessMimeType(asset.fileName) ?? 'application/octet-stream';

    const content = asset.content;
    if (!content) {
      this._logger.error('ResolvedAssetFile has no content', { asset });
      throw new Error('ResolvedAssetFile has no content');
    }

    const contentBase64 = await this.toBase64(content);

    return {
      relativePath: asset.relativeAssetPath,
      vaultPath: asset.vaultPath,
      fileName: asset.fileName,
      mimeType,
      contentBase64,
    };
  }

  /**
   * Hashes of the assets that the upload skips because the server already holds them. The
   * server keeps these assets in production: the plugin sends them with the finish.
   */
  async getUnchangedAssetHashes(assets: ResolvedAssetFile[]): Promise<string[]> {
    if (!Array.isArray(assets) || assets.length === 0) {
      return [];
    }
    const prepared = await this.getOrPrepareUpload(assets);
    return prepared.skippedHashes;
  }

  private async getOrPrepareUpload(assets: ResolvedAssetFile[]): Promise<PreparedAssetUpload> {
    const existing = this.preparedUploadsByAssetList.get(assets);
    if (existing) {
      return existing;
    }

    const preparedUploadPromise = this.prepareUploadInternal(assets);
    this.preparedUploadsByAssetList.set(assets, preparedUploadPromise);
    return preparedUploadPromise;
  }

  private async prepareUploadInternal(assets: ResolvedAssetFile[]): Promise<PreparedAssetUpload> {
    let keptAssets = assets;
    let skippedCount = 0;
    let skippedHashes: string[] = [];
    const skippedImages: { relativePath: string; sourceHash: string }[] = [];
    const skippedImageSources = new Map<string, ResolvedAssetFile>();

    if (
      this.deduplicationEnabled &&
      (this.existingAssetHashes.size > 0 || this.existingSourceHashes.size > 0)
    ) {
      this._logger.debug('Computing asset hashes for client-side deduplication');
      // The hash covers the raw bytes, as the server computes it: nothing is encoded in base64 here.
      const assetsWithHashes = await processWithConcurrencyControl(
        assets,
        async (asset) => ({
          asset,
          hash: await this.assetHasher.computeHash(this.toBuffer(asset)),
        }),
        { concurrency: this.concurrencyLimit, batchSize: 10 }
      );

      keptAssets = assetsWithHashes
        .filter((item) => {
          if (this.existingAssetHashes.has(item.hash)) {
            this._logger.debug('Asset already exists on server, skipping', {
              fileName: item.asset.fileName,
              hash: item.hash,
            });
            return false;
          }
          // The server optimized this image earlier: it holds the optimized version, not these bytes.
          if (this.existingSourceHashes.has(item.hash)) {
            skippedImages.push({
              relativePath: item.asset.relativeAssetPath,
              sourceHash: item.hash,
            });
            skippedImageSources.set(item.asset.relativeAssetPath, item.asset);
            return false;
          }
          return true;
        })
        .map((item) => item.asset);

      skippedCount = assets.length - keptAssets.length;
      skippedHashes = [
        ...new Set(
          assetsWithHashes
            .filter((item) => this.existingAssetHashes.has(item.hash))
            .map((item) => item.hash)
        ),
      ];

      this._logger.info('Client-side deduplication completed', {
        totalAssets: assets.length,
        skippedAssets: skippedCount,
        newAssets: keptAssets.length,
      });
    }

    let filteredAssets: ApiAsset[];
    try {
      filteredAssets = await processWithConcurrencyControl(
        keptAssets,
        async (asset) => await this.getOrBuildApiAsset(asset),
        {
          concurrency: this.concurrencyLimit,
          batchSize: 10,
          onProgress: (completed, total) => {
            this._logger.debug('Assets preparation progress', {
              completed,
              total,
              percent: ((completed / total) * 100).toFixed(1),
            });
          },
        }
      );
    } catch (err) {
      this._logger.error('Failed to build API assets', { error: err });
      throw err;
    }

    const batches = await batchByBytesAsync(filteredAssets, this.maxBytesPerRequest, (batch) => ({
      assets: batch,
    }));

    return {
      totalAssets: assets.length,
      filteredAssets,
      skippedCount,
      skippedHashes,
      skippedImages,
      skippedImageSources,
      batches,
    };
  }
  private async uploadFallback(assets: ApiAsset[]): Promise<void> {
    const batches = await batchByBytesAsync(assets, this.maxBytesPerRequest, (batch) => ({
      assets: batch,
    }));
    for (const batch of batches) {
      const uploadId = await batchUploadId('assets', this.sessionId, { assets: batch });
      const chunks = await this.chunkedUploadService.prepareUpload(uploadId, { assets: batch });
      await this.chunkedUploadService.uploadAll(
        chunks,
        this.createChunkUploader(),
        () => undefined
      );
    }
  }

  private async getOrBuildApiAsset(asset: ResolvedAssetFile): Promise<ApiAsset> {
    const existing = this.apiAssetsBySourceAsset.get(asset);
    if (existing) {
      return existing;
    }

    const buildPromise = this.buildApiAsset(asset);
    this.apiAssetsBySourceAsset.set(asset, buildPromise);
    return buildPromise;
  }

  private toBuffer(asset: ResolvedAssetFile): Buffer {
    const content = asset.content;
    if (!content) {
      this._logger.error('ResolvedAssetFile has no content', { asset });
      throw new Error('ResolvedAssetFile has no content');
    }
    if (content instanceof ArrayBuffer) {
      return Buffer.from(content);
    }
    return Buffer.from(content.buffer, content.byteOffset, content.byteLength);
  }

  private async toBase64(content: ArrayBuffer | Uint8Array): Promise<string> {
    if (content instanceof ArrayBuffer) {
      return Buffer.from(content).toString('base64');
    }
    if (content instanceof Uint8Array) {
      return Buffer.from(content.buffer, content.byteOffset, content.byteLength).toString('base64');
    }
    this._logger.error('Unsupported asset content type', {
      contentType: typeof content,
    });
    throw new Error('Unsupported asset content type');
  }

  private guessMimeType(fileName: string): string {
    const ext = fileName.split('.').pop()?.toLowerCase();
    switch (ext) {
      case 'png':
        return 'image/png';
      case 'jpg':
      case 'jpeg':
        return 'image/jpeg';
      case 'gif':
        return 'image/gif';
      case 'svg':
        return 'image/svg+xml';
      case 'webp':
        return 'image/webp';
      case 'pdf':
        return 'application/pdf';
      case 'mp3':
        return 'audio/mpeg';
      case 'wav':
        return 'audio/wav';
      case 'ogg':
        return 'audio/ogg';
      case 'mp4':
        return 'video/mp4';
      case 'webm':
        return 'video/webm';
      default:
        return 'application/octet-stream';
    }
  }
}
