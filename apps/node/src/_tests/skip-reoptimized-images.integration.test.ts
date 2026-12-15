import { promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import { CreateSessionHandler, UploadAssetsHandler, UploadNotesHandler } from '@core-application';
import { NoteHashService } from '@core-application/publishing/services/note-hash.service';
import { DetectAssetsService } from '@core-application/vault-parsing/services/detect-assets.service';
import { DetectLeafletBlocksService } from '@core-application/vault-parsing/services/detect-leaflet-blocks.service';
import type { ImageOptimizerPort, LoggerPort, PublishableNote } from '@core-domain';
import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';

import { AssetsFileSystemStorage } from '../infra/filesystem/assets-file-system.storage';
import { FileSystemSessionRepository } from '../infra/filesystem/file-system-session.repository';
import { ManifestFileSystem } from '../infra/filesystem/manifest-file-system';
import { NotesFileSystemStorage } from '../infra/filesystem/notes-file-system.storage';
import { SessionNotesFileStorage } from '../infra/filesystem/session-notes-file.storage';
import { StagingManager } from '../infra/filesystem/staging-manager';
import { CalloutRendererService } from '../infra/markdown/callout-renderer.service';
import { MarkdownItRenderer } from '../infra/markdown/markdown-it.renderer';
import { SessionFinalizerService } from '../infra/sessions/session-finalizer.service';
import { AssetHashService } from '../infra/utils/asset-hash.service';

class NullLogger implements LoggerPort {
  private currentLevel = 4;

  set level(level: number) {
    this.currentLevel = level;
  }

  get level(): number {
    return this.currentLevel;
  }

  child(): LoggerPort {
    return this;
  }
  debug(): void {}
  info(): void {}
  warn(): void {}
  error(): void {}
}

class SequentialIdGenerator {
  private current = 0;

  generateId(): string {
    this.current += 1;
    return `session-${this.current}`;
  }
}

function createSourceNote(): PublishableNote {
  return {
    noteId: 'ektaron-note',
    title: 'Ektaron',
    vaultPath: 'Ektaron/Ektaron.md',
    relativePath: 'Ektaron/Ektaron.md',
    content: [
      '## Carte',
      '',
      '```leaflet',
      'id: Ektaron-map',
      'image: [[Ektaron.png]]',
      'height: 700px',
      'scale: 1365',
      '```',
    ].join('\n'),
    frontmatter: {
      flat: {},
      nested: {},
      tags: [],
    },
    folderConfig: {
      id: 'folder-1',
      vaultFolder: 'Ektaron',
      routeBase: '/worlds',
      vpsId: 'vps-1',
      ignoredCleanupRuleIds: [],
    },
    routing: {
      slug: 'ektaron',
      path: '/worlds',
      fullPath: '/worlds/ektaron',
      routeBase: '/worlds',
    },
    eligibility: {
      isPublishable: true,
    },
    publishedAt: new Date('2026-03-16T10:00:00.000Z'),
    resolvedWikilinks: [],
  };
}

function createParsedNote(logger: LoggerPort): PublishableNote {
  return new DetectAssetsService(logger).process(
    new DetectLeafletBlocksService(logger).process([createSourceNote()])
  )[0];
}

function createOptimizer(webpBytes: Buffer): ImageOptimizerPort {
  return {
    isOptimizable: jest.fn().mockReturnValue(true),
    optimize: jest.fn().mockResolvedValue({
      data: new Uint8Array(webpBytes),
      format: 'webp',
      originalFilename: 'Ektaron.png',
      optimizedFilename: 'Ektaron.webp',
      originalSize: 1024,
      optimizedSize: webpBytes.length,
      width: 100,
      height: 100,
      wasOptimized: true,
    }),
    getConfig: jest.fn().mockReturnValue({
      enabled: true,
      convertToWebp: true,
      quality: 85,
      maxWidth: 4096,
      maxHeight: 4096,
      maxSizeBytes: 10 * 1024 * 1024,
      preserveFormat: false,
    }),
  };
}

describe('Skipped optimized images integration', () => {
  let tempDir: string;
  let contentRoot: string;
  let assetsRoot: string;
  let sessionsRoot: string;
  let logger: LoggerPort;
  let stagingManager: StagingManager;
  let sessionRepository: FileSystemSessionRepository;
  let productionManifestStorage: ManifestFileSystem;
  let createSessionHandler: CreateSessionHandler;
  let uploadNotesHandler: UploadNotesHandler;
  let uploadAssetsHandler: UploadAssetsHandler;
  let sessionFinalizer: SessionFinalizerService;
  let assetHasher: AssetHashService;
  let pngBytes: Buffer;
  let webpBytes: Buffer;
  let optimizer: ImageOptimizerPort;

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'skip-optimized-images-'));
    contentRoot = path.join(tempDir, 'content');
    assetsRoot = path.join(tempDir, 'assets');
    sessionsRoot = path.join(tempDir, 'sessions');

    await fs.mkdir(contentRoot, { recursive: true });
    await fs.mkdir(assetsRoot, { recursive: true });
    await fs.mkdir(sessionsRoot, { recursive: true });

    logger = new NullLogger();
    pngBytes = Buffer.from('raw-png-bytes');
    webpBytes = Buffer.from('optimized-webp-bytes');

    stagingManager = new StagingManager(contentRoot, assetsRoot, logger);
    sessionRepository = new FileSystemSessionRepository(sessionsRoot);
    productionManifestStorage = new ManifestFileSystem(contentRoot, logger);
    assetHasher = new AssetHashService();

    const sessionNotesStorage = new SessionNotesFileStorage(contentRoot, logger);
    const markdownRenderer = new MarkdownItRenderer(new CalloutRendererService(), logger);

    optimizer = createOptimizer(webpBytes);

    createSessionHandler = new CreateSessionHandler(
      new SequentialIdGenerator(),
      sessionRepository,
      productionManifestStorage,
      logger,
      optimizer
    );

    uploadNotesHandler = new UploadNotesHandler(
      markdownRenderer,
      (sessionId) =>
        new NotesFileSystemStorage(stagingManager.contentStagingPath(sessionId), logger),
      (sessionId) => new ManifestFileSystem(stagingManager.contentStagingPath(sessionId), logger),
      logger,
      sessionNotesStorage,
      undefined,
      new NoteHashService()
    );

    uploadAssetsHandler = new UploadAssetsHandler(
      (sessionId) =>
        new AssetsFileSystemStorage(stagingManager.assetsStagingPath(sessionId), logger),
      (sessionId) => new ManifestFileSystem(stagingManager.contentStagingPath(sessionId), logger),
      assetHasher,
      undefined,
      undefined,
      optimizer,
      logger,
      productionManifestStorage
    );

    sessionFinalizer = new SessionFinalizerService(
      sessionNotesStorage,
      stagingManager,
      markdownRenderer,
      (sessionId) =>
        new NotesFileSystemStorage(stagingManager.contentStagingPath(sessionId), logger),
      (sessionId) => new ManifestFileSystem(stagingManager.contentStagingPath(sessionId), logger),
      sessionRepository,
      logger
    );
  });

  afterEach(async () => {
    await fs.rm(tempDir, {
      recursive: true,
      force: true,
      maxRetries: 5,
      retryDelay: 100,
    });
  });

  it('does not resend nor reoptimize an unchanged image, and keeps the note link valid', async () => {
    const route = '/worlds/ektaron';

    const publishOnce = async (skipImage: boolean) => {
      const parsedNote = createParsedNote(logger);
      const createResult = await createSessionHandler.handle({
        notesPlanned: 1,
        assetsPlanned: 1,
        batchConfig: { maxBytesPerRequest: 1024 * 1024 },
      });
      const sessionId = createResult.sessionId;
      const stagingManifestStorage = new ManifestFileSystem(
        stagingManager.contentStagingPath(sessionId),
        logger
      );

      await uploadNotesHandler.handle({ sessionId, notes: [parsedNote] });

      // What the plugin does: an image whose original bytes match a known source hash is not sent.
      const sourceHash = await assetHasher.computeHash(pngBytes);
      const known = skipImage && (createResult.existingSourceHashes ?? []).includes(sourceHash);
      const uploadResult = await uploadAssetsHandler.handle({
        sessionId,
        assets: known
          ? []
          : [
              {
                relativePath: 'Ektaron.png',
                vaultPath: '_assets/Ektaron.png',
                fileName: 'Ektaron.png',
                mimeType: 'image/png',
                contentBase64: pngBytes.toString('base64'),
              },
            ],
        skippedImages: known ? [{ relativePath: 'Ektaron.png', sourceHash }] : undefined,
      });

      const session = await sessionRepository.findById(sessionId);
      if (session && uploadResult.renamedAssets) {
        await sessionRepository.save({
          ...session,
          assetPathMappings: {
            ...(session.assetPathMappings ?? {}),
            ...uploadResult.renamedAssets,
          },
        });
      }

      await sessionFinalizer.rebuildFromStored(sessionId);
      const stagingManifest = await stagingManifestStorage.load();
      await stagingManager.promoteSession(
        sessionId,
        [route],
        undefined,
        undefined,
        `${sessionId}-rev`,
        { unchangedAssetHashes: [] }
      );

      const finalManifest = await productionManifestStorage.load();
      return { createResult, uploadResult, stagingManifest, finalManifest, sourceHash };
    };

    const first = await publishOnce(true);
    expect(first.createResult.existingSourceHashes).toBeUndefined();
    expect(first.uploadResult.published).toBe(1);
    expect(optimizer.optimize).toHaveBeenCalledTimes(1);

    const second = await publishOnce(true);

    // The second publication knows the original bytes of the image and does not resend them.
    expect(second.createResult.existingSourceHashes).toEqual([first.sourceHash]);
    expect(optimizer.optimize).toHaveBeenCalledTimes(1);
    expect(second.uploadResult.published).toBe(0);
    expect(second.uploadResult.skippedAssets).toEqual(['Ektaron.webp']);
    expect(second.uploadResult.renamedAssets).toEqual({ 'Ektaron.png': 'Ektaron.webp' });
    expect(second.uploadResult.errors).toBeUndefined();
    // Declared like the plugin does: only the staged image keeps the asset in production.
    expect(second.stagingManifest?.assets).toEqual([
      expect.objectContaining({ path: 'Ektaron.webp', sourceHash: first.sourceHash }),
    ]);

    // The note still points to the published image, and the image is still served.
    expect(second.stagingManifest?.pages[0].leafletBlocks?.[0].imageOverlays?.[0].path).toBe(
      'Ektaron.webp'
    );
    await expect(fs.access(path.join(assetsRoot, 'Ektaron.webp'))).resolves.toBeUndefined();

    // The production manifest keeps the image and its source hash for the next publication.
    expect(second.finalManifest?.assets).toEqual([
      expect.objectContaining({ path: 'Ektaron.webp', sourceHash: first.sourceHash }),
    ]);
    const third = await publishOnce(true);
    expect(third.createResult.existingSourceHashes).toEqual([first.sourceHash]);
    expect(optimizer.optimize).toHaveBeenCalledTimes(1);
    await expect(fs.access(path.join(assetsRoot, 'Ektaron.webp'))).resolves.toBeUndefined();
  }, 20_000);
});
