import { buildUploadSessionNotes, type UploadSessionNote } from '@core-application';
import { ChunkedUploadService } from '@core-application/publishing/services/chunked-upload.service';
import { processWithControlledConcurrency } from '@core-application/utils/concurrency.util';
import { ProgressStepId } from '@core-domain/entities/progress-step';
import type { PublishableNote } from '@core-domain/entities/publishable-note';
import type { SanitizationRules } from '@core-domain/entities/sanitization-rules';
import type { LoggerPort } from '@core-domain/ports/logger-port';
import type { ProgressPort } from '@core-domain/ports/progress-port';
import type { StepProgressManagerPort } from '@core-domain/ports/step-progress-manager-port';
import type { UploaderPort } from '@core-domain/ports/uploader-port';

import { type SessionApiClient } from '../services/session-api.client';
import { batchByBytes, batchByBytesAsync } from '../utils/batch-by-bytes.util';
import { batchUploadId } from '../utils/batch-upload-id.util';
import { BrowserEncodingAdapter } from './browser-encoding.adapter';
import { NoteChunkUploaderAdapter } from './chunk-uploader.adapter';
import { ObsidianCompressionAdapter } from './obsidian-compression.adapter';

export class NotesUploaderAdapter implements UploaderPort {
  private readonly _logger: LoggerPort;
  private readonly chunkedUploadService: ChunkedUploadService;
  private readonly concurrencyLimit: number;
  private readonly uploadNotesByNotes = new WeakMap<PublishableNote[], UploadSessionNote[]>();
  private readonly batchesByNotes = new WeakMap<PublishableNote[], UploadSessionNote[][]>();

  constructor(
    private readonly sessionClient: SessionApiClient,
    private readonly sessionId: string,
    logger: LoggerPort,
    private readonly maxBytesPerRequest: number,
    private readonly progress?: ProgressPort | StepProgressManagerPort,
    private readonly cleanupRules?: SanitizationRules[],
    concurrencyLimit?: number
  ) {
    this._logger = logger.child({ component: 'NotesUploaderAdapter' });
    this.concurrencyLimit = concurrencyLimit || 3; // Default to 3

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

  async upload(notes: PublishableNote[]): Promise<boolean> {
    if (!Array.isArray(notes) || notes.length === 0) {
      this._logger.debug('No notes to upload.');
      return false;
    }

    const uploadNotes = this.getUploadNotes(notes);
    const cachedBatches = this.batchesByNotes.get(notes);
    const batches =
      cachedBatches ??
      (await batchByBytesAsync(uploadNotes, this.maxBytesPerRequest, (batch) => ({
        notes: batch,
      })));

    if (!cachedBatches) {
      this.batchesByNotes.set(notes, batches);
    }

    this._logger.debug(
      `Uploading ${notes.length} notes in ${batches.length} batch(es) with concurrency=3 (maxBytes=${this.maxBytesPerRequest})`
    );

    // Batches the server already processed in this session (resumed session) are not resent.
    const acknowledged = new Set(await this.sessionClient.getUploadedBatchIds(this.sessionId));

    // Upload batches in parallel with controlled concurrency
    let batchIndex = 0;
    await processWithControlledConcurrency(
      batches,
      async (batch) => {
        const currentBatchIndex = ++batchIndex;

        // Ajouter les cleanupRules uniquement au premier batch
        const payload: { notes: PublishableNote[]; cleanupRules?: SanitizationRules[] } = {
          notes: batch as PublishableNote[],
        };

        if (currentBatchIndex === 1 && this.cleanupRules && this.cleanupRules.length > 0) {
          payload.cleanupRules = this.cleanupRules;
          this._logger.debug('Including cleanup rules in first batch', {
            rulesCount: this.cleanupRules.length,
          });
        }

        // Named after its content: the same batch keeps its id when the session is resumed.
        const uploadId = await batchUploadId('notes', this.sessionId, payload);
        if (acknowledged.has(uploadId)) {
          this._logger.debug('Notes batch already acknowledged, skipped', { uploadId });
          this.advanceProgress(batch.length);
          return;
        }

        this._logger.debug('Preparing chunked upload for batch', {
          uploadId,
          batchIndex: currentBatchIndex,
          totalBatches: batches.length,
          batchSize: batch.length,
        });

        const chunks = await this.chunkedUploadService.prepareUpload(uploadId, payload);

        // Create uploader adapter for this session
        const uploader = new NoteChunkUploaderAdapter(this.sessionClient, this.sessionId);

        await this.chunkedUploadService.uploadAll(chunks, uploader, (current, total) => {
          this._logger.debug('Chunk upload progress', {
            uploadId,
            batchIndex: currentBatchIndex,
            current,
            total,
            percentComplete: ((current / total) * 100).toFixed(2),
          });
        });

        this._logger.debug('Notes batch uploaded', {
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

    this._logger.debug('Successfully uploaded notes to session');
    return true;
  }

  /**
   * Retourne le nombre de batchs
   */
  getBatchInfo(notes: PublishableNote[]): { batchCount: number } {
    if (!Array.isArray(notes) || notes.length === 0) {
      return { batchCount: 0 };
    }

    const uploadNotes = this.getUploadNotes(notes);
    const batches =
      this.batchesByNotes.get(notes) ??
      batchByBytes(uploadNotes, this.maxBytesPerRequest, (batch) => ({
        notes: batch,
      }));

    this.batchesByNotes.set(notes, batches);

    return {
      batchCount: batches.length,
    };
  }

  private getUploadNotes(notes: PublishableNote[]): UploadSessionNote[] {
    const cached = this.uploadNotesByNotes.get(notes);
    if (cached) {
      return cached;
    }

    const uploadNotes = buildUploadSessionNotes(notes);
    this.uploadNotesByNotes.set(notes, uploadNotes);
    return uploadNotes;
  }

  private advanceProgress(step: number): void {
    if (!this.progress) return;

    if ('advanceStep' in this.progress) {
      // C'est un StepProgressManagerPort
      this.progress.advanceStep(ProgressStepId.UPLOAD_NOTES, step);
    } else {
      // C'est un ProgressPort
      this.progress.advance(step);
    }
  }
}
