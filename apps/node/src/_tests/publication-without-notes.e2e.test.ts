/**
 * Publication that uploads no note: the plugin skips every unchanged note and only sends the vault
 * paths it still publishes. The server must finalize it, remove the pages that left that list, and
 * keep the rest of the site as it is.
 */

import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  CreateSessionHandler,
  FinishSessionHandler,
  UploadAssetsHandler,
  UploadNotesHandler,
} from '@core-application';
import {
  type ImageOptimizerPort,
  type LoggerPort,
  LogLevel,
  type PublishableNote,
} from '@core-domain';

import { AssetsFileSystemStorage } from '../infra/filesystem/assets-file-system.storage';
import { FileSystemSessionRepository } from '../infra/filesystem/file-system-session.repository';
import { ManifestFileSystem } from '../infra/filesystem/manifest-file-system';
import { NotesFileSystemStorage } from '../infra/filesystem/notes-file-system.storage';
import { SessionNotesFileStorage } from '../infra/filesystem/session-notes-file.storage';
import { StagingManager } from '../infra/filesystem/staging-manager';
import { UuidIdGenerator } from '../infra/id/uuid-id.generator';
import { CalloutRendererService } from '../infra/markdown/callout-renderer.service';
import { MarkdownItRenderer } from '../infra/markdown/markdown-it.renderer';
import { SessionFinalizationJobService } from '../infra/sessions/session-finalization-job.service';
import { SessionFinalizerService } from '../infra/sessions/session-finalizer.service';
import { AssetHashService } from '../infra/utils/asset-hash.service';

const silentLogger: LoggerPort = {
  level: LogLevel.error,
  child: () => silentLogger,
  debug: () => undefined,
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
} as unknown as LoggerPort;

const folderConfig = {
  id: 'blog',
  vaultFolder: 'Vault/Blog',
  routeBase: '/blog',
  vpsId: 'repro-vps',
  displayName: 'Blog',
  ignoredCleanupRuleIds: [],
};

const customIndexConfigs = [
  {
    id: 'blog-index',
    folderPath: '/blog',
    indexFilePath: 'Vault/Blog/Home.md',
    isRootIndex: false,
  },
];

function note(title: string, content: string): PublishableNote {
  return {
    noteId: title.toLowerCase(),
    title,
    vaultPath: `Vault/Blog/${title}.md`,
    relativePath: `${title}.md`,
    content,
    frontmatter: { flat: { publish: true }, nested: {}, tags: [] },
    folderConfig,
    publishedAt: new Date('2025-01-01T00:00:00.000Z'),
    eligibility: { isPublishable: true },
    routing: { slug: '', path: '', routeBase: '', fullPath: '' },
  } as unknown as PublishableNote;
}

const HOME = 'Vault/Blog/Home.md';
const ALPHA = 'Vault/Blog/Alpha.md';
const BETA = 'Vault/Blog/Beta.md';
const ALL = [HOME, ALPHA, BETA];

const firstNotes = [
  note('Home', 'Welcome text of the folder.'),
  note('Alpha', 'Alpha is a note.'),
  note('Beta', 'Beta is a note.'),
];

const rootIndexConfigs = [
  { id: 'root-index', folderPath: '', indexFilePath: HOME, isRootIndex: true },
];

/** Stands for the image optimization: the published file is a .webp with other bytes. */
const optimizer = {
  isOptimizable: (filename: string) => filename.endsWith('.png'),
  optimize: async (content: Buffer, filename: string) => ({
    data: Buffer.concat([Buffer.from('webp:'), content]),
    format: 'webp',
    optimizedFilename: filename.replace(/\.png$/, '.webp'),
  }),
  getConfig: () => ({ enabled: true, convertToWebp: true, quality: 85 }),
} as unknown as ImageOptimizerPort;

interface Sent {
  assets?: { name: string; bytes: string }[];
  skippedImages?: { relativePath: string; sourceHash: string }[];
  indexConfigs?: typeof customIndexConfigs;
  /** Stands for the server refusing a file (type, size or scan). */
  refuses?: string;
  /** Stands for the renames that the upload of the assets returns. */
  renames?: Record<string, string>;
  /** The publisher confirmed a publication that removes a large share of the pages. */
  allowMassDelete?: boolean;
}

// Each test publishes the whole site several times on disk.
jest.setTimeout(30_000);

describe('Publication without any note to upload', () => {
  let tmpDir: string;
  /** Finalizes the last session again, as a restart of the server does. */
  let replay: () => Promise<unknown>;
  let contentRoot: string;

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'publication-without-notes-'));
    contentRoot = path.join(tmpDir, 'content');
    for (const dir of ['content', 'assets', 'sessions']) {
      await fs.mkdir(path.join(tmpDir, dir), { recursive: true });
    }
  });

  afterEach(async () => {
    // Windows can keep a handle on a file for a moment after its last write.
    await fs.rm(tmpDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });

  const publish = async (
    notes: PublishableNote[],
    vaultPaths: string[] | undefined,
    {
      assets = [],
      skippedImages = [],
      indexConfigs = customIndexConfigs,
      refuses,
      allowMassDelete,
      renames,
    }: Sent = {}
  ) => {
    const stagingManager = new StagingManager(
      contentRoot,
      path.join(tmpDir, 'assets'),
      silentLogger
    );
    const sessionRepository = new FileSystemSessionRepository(path.join(tmpDir, 'sessions'));
    const sessionNotesStorage = new SessionNotesFileStorage(contentRoot, silentLogger);
    const markdownRenderer = new MarkdownItRenderer(new CalloutRendererService(), silentLogger);
    const stagingNotes = (sid: string): NotesFileSystemStorage =>
      new NotesFileSystemStorage(stagingManager.contentStagingPath(sid), silentLogger);
    const stagingManifest = (sid: string): ManifestFileSystem =>
      new ManifestFileSystem(stagingManager.contentStagingPath(sid), silentLogger);

    const createSession = new CreateSessionHandler(
      new UuidIdGenerator(),
      sessionRepository,
      new ManifestFileSystem(contentRoot, silentLogger),
      silentLogger
    );
    const uploadNotes = new UploadNotesHandler(
      markdownRenderer,
      stagingNotes,
      stagingManifest,
      silentLogger,
      sessionNotesStorage,
      undefined,
      undefined
    );
    const finalizer = new SessionFinalizerService(
      sessionNotesStorage,
      stagingManager,
      markdownRenderer,
      stagingNotes,
      stagingManifest,
      sessionRepository,
      silentLogger
    );
    const jobs = new SessionFinalizationJobService(
      finalizer,
      stagingManager,
      sessionRepository,
      silentLogger,
      1,
      { maxDeleteRatio: 0.5 }
    );

    const started = await createSession.handle({
      notesPlanned: 0,
      assetsPlanned: 0,
      batchConfig: { maxBytesPerRequest: 1_000_000 },
      ignoreRules: [],
      ignoredTags: [],
      folderDisplayNames: { 'Vault/Blog': 'Blog' },
      customIndexConfigs: indexConfigs,
      pipelineSignature: { version: 'repro', renderSettingsHash: 'repro' },
      deduplicationEnabled: true,
    });
    if (notes.length > 0) {
      await uploadNotes.handle({ sessionId: started.sessionId, notes, cleanupRules: [] });
    }
    if (assets.length > 0 || skippedImages.length > 0) {
      const uploadAssets = new UploadAssetsHandler(
        (sid: string) =>
          new AssetsFileSystemStorage(stagingManager.assetsStagingPath(sid), silentLogger),
        stagingManifest,
        new AssetHashService(),
        {
          validate: async (content: Buffer) => {
            if (refuses && content.toString().includes(refuses)) throw new Error('Refused file');
            return { valid: true, detectedMimeType: 'image/webp', sizeBytes: content.length };
          },
        },
        undefined,
        optimizer,
        silentLogger,
        new ManifestFileSystem(contentRoot, silentLogger)
      );
      const uploaded = await uploadAssets.handle({
        sessionId: started.sessionId,
        assets: assets.map(({ name, bytes }) => ({
          vaultPath: name,
          relativePath: name,
          fileName: name,
          mimeType: 'application/octet-stream',
          contentBase64: Buffer.from(bytes).toString('base64'),
        })),
        skippedImages,
      });
      // As the session controller does: the renames are applied by the finalization.
      const session = await sessionRepository.findById(started.sessionId);
      if (session && uploaded.renamedAssets) {
        await sessionRepository.save({ ...session, assetPathMappings: uploaded.renamedAssets });
      }
    }
    const opened = await sessionRepository.findById(started.sessionId);
    if (renames && opened) {
      await sessionRepository.save({ ...opened, assetPathMappings: renames });
    }
    await new FinishSessionHandler(sessionRepository).handle({
      sessionId: started.sessionId,
      notesProcessed: notes.length,
      assetsProcessed: assets.length,
      vaultPaths,
      unchangedAssetHashes: [],
      ...(allowMassDelete ? { allowMassDelete } : {}),
    });
    replay = async () => jobs.waitForJob(await jobs.queueFinalization(started.sessionId), 60_000);
    const jobId = await jobs.queueFinalization(started.sessionId);
    return jobs.waitForJob(jobId, 60_000);
  };

  const pageVaultPaths = async (): Promise<string[]> => {
    const manifest = await new ManifestFileSystem(contentRoot, silentLogger).load();
    return (manifest?.pages ?? []).map((page) => page.vaultPath as string).sort();
  };

  const read = (relativePath: string): Promise<string> =>
    fs.readFile(path.join(contentRoot, relativePath), 'utf8');

  it('completes a republication where nothing changed', async () => {
    await publish(firstNotes, ALL);

    const job = await publish([], ALL);

    expect(job?.status).toBe('completed');
    expect(await pageVaultPaths()).toEqual([ALPHA, BETA, HOME]);
    await expect(read('blog/alpha.html')).resolves.toContain('Alpha is a note.');
  });

  it('removes the page of a note that left the list, with no other change', async () => {
    await publish(firstNotes, ALL);

    const job = await publish([], [HOME, ALPHA]);

    expect(job?.status).toBe('completed');
    expect(await pageVaultPaths()).toEqual([ALPHA, HOME]);
    await expect(read('blog/beta.html')).rejects.toThrow();
    const index = await read('blog/index.html');
    expect(index).toContain('Alpha');
    expect(index).not.toContain('Beta');
  });

  it('keeps the custom folder index when its note is not sent again', async () => {
    await publish(firstNotes, ALL);
    await expect(read('blog/index.html')).resolves.toContain('Welcome text of the folder.');

    await publish([], ALL);

    await expect(read('blog/index.html')).resolves.toContain('Welcome text of the folder.');
  });

  it('keeps the custom folder index when only another note is sent', async () => {
    await publish(firstNotes, ALL);

    await publish([note('Alpha', 'Alpha was edited.')], ALL);

    await expect(read('blog/index.html')).resolves.toContain('Welcome text of the folder.');
  });

  it.each([
    ['the plugin sent no vault path list', undefined, 'Staging manifest not found'],
    ['the vault path list is empty', [] as string[], 'MASS_DELETE'],
  ])('fails and leaves the site as it is when %s', async (_case, vaultPaths, message) => {
    await publish(firstNotes, ALL);

    await expect(publish([], vaultPaths)).rejects.toThrow(message);

    expect(await pageVaultPaths()).toEqual([ALPHA, BETA, HOME]);
  });

  it('fails when nothing was ever published', async () => {
    await expect(publish([], ALL)).rejects.toThrow('Staging manifest not found');
  });

  const assetFile = (name: string): Promise<string> =>
    fs.readFile(path.join(tmpDir, 'assets', name), 'utf8');

  const manifestAssetPaths = async (): Promise<string[]> => {
    const manifest = await new ManifestFileSystem(contentRoot, silentLogger).load();
    return (manifest?.assets ?? []).map((asset) => asset.path).sort();
  };

  const image = { name: 'map.png', bytes: 'first-image' };

  it('keeps an optimized image that the plugin skips', async () => {
    await publish(firstNotes, ALL, { assets: [image] });
    const sourceHash = await new AssetHashService().computeHash(Buffer.from(image.bytes));

    await publish([], ALL, { skippedImages: [{ relativePath: 'map.png', sourceHash }] });

    await expect(assetFile('map.webp')).resolves.toBe('webp:first-image');
    expect(await manifestAssetPaths()).toEqual(['map.webp']);
  });

  it('records an image that changed while no note did', async () => {
    await publish(firstNotes, ALL, { assets: [image] });

    await publish([], ALL, { assets: [{ name: 'map.png', bytes: 'second-image' }] });

    await expect(assetFile('map.webp')).resolves.toBe('webp:second-image');
    expect(await manifestAssetPaths()).toEqual(['map.webp']);
    const manifest = await new ManifestFileSystem(contentRoot, silentLogger).load();
    expect(manifest?.assets?.[0].hash).toBe(
      await new AssetHashService().computeHash(Buffer.from('webp:second-image'))
    );
  });

  it.each([
    ['the plugin sent no vault path list', undefined, 'Staging manifest not found'],
    ['the vault path list is empty', [] as string[], 'MASS_DELETE'],
  ])('fails with an asset alone when %s', async (_case, vaultPaths, message) => {
    await publish(firstNotes, ALL);

    await expect(publish([], vaultPaths, { assets: [image] })).rejects.toThrow(message);

    expect(await pageVaultPaths()).toEqual([ALPHA, BETA, HOME]);
  });

  it('drops the links to a page removed with no other change', async () => {
    await publish([firstNotes[0], note('Alpha', 'See [[Beta]] for more.'), firstNotes[2]], ALL);
    await expect(read('blog/alpha.html')).resolves.toContain('href="/blog/beta"');

    await publish([], [HOME, ALPHA]);

    await expect(read('blog/alpha.html')).resolves.not.toContain('href="/blog/beta"');
  });

  it('does not give the content of the former index note to another one', async () => {
    await publish(firstNotes, ALL);

    await publish([], [ALPHA, BETA], {
      indexConfigs: [{ ...customIndexConfigs[0], indexFilePath: ALPHA }],
    });

    await expect(read('blog/index.html')).resolves.not.toContain('Welcome text of the folder.');
  });

  it('keeps the custom root index when its note is not sent again', async () => {
    await publish(firstNotes, ALL, { indexConfigs: rootIndexConfigs });
    await expect(read('index.html')).resolves.toContain('Welcome text of the folder.');

    await publish([], ALL, { indexConfigs: rootIndexConfigs });

    await expect(read('index.html')).resolves.toContain('Welcome text of the folder.');
  });

  it.each([
    ['no other change', [] as PublishableNote[]],
    ['another note sent', [note('Alpha', 'Alpha was edited.')]],
  ])('drops a dead link from the reused index text, with %s', async (_case, sent) => {
    await publish([note('Home', 'See [[Beta]] first.'), firstNotes[1], firstNotes[2]], ALL);
    await expect(read('blog/index.html')).resolves.toContain('href="/blog/beta"');

    await publish(sent, [HOME, ALPHA]);

    const index = await read('blog/index.html');
    expect(index).toContain('first.');
    expect(index).not.toContain('href="/blog/beta"');
    await publish([], [HOME, ALPHA]);
    await expect(read('blog/index.html')).resolves.toContain('first.');
  });

  it('restores a link of the reused index text when its target comes back', async () => {
    await publish([note('Home', 'See [[Beta]] first.'), firstNotes[1], firstNotes[2]], ALL);
    await publish([], [HOME, ALPHA]);

    await publish([firstNotes[2]], ALL);

    await expect(read('blog/index.html')).resolves.toContain('href="/blog/beta"');
  });

  it('removes the text of an index note that left the vault', async () => {
    await publish(firstNotes, ALL);

    await publish([], [ALPHA, BETA]);

    expect(await pageVaultPaths()).toEqual([ALPHA, BETA]);
    await expect(read('blog/index.html')).resolves.not.toContain('Welcome text of the folder.');
  });

  it.each([
    ['no note sent', [] as PublishableNote[]],
    ['another note sent', [note('Beta', 'Beta was edited.')]],
  ])('keeps the published image when its new version is refused, with %s', async (_case, sent) => {
    await publish(firstNotes, ALL, { assets: [image] });

    await publish(sent, ALL, {
      assets: [{ name: 'map.png', bytes: 'second-image' }],
      refuses: 'second',
    });

    await expect(assetFile('map.webp')).resolves.toBe('webp:first-image');
    expect(await manifestAssetPaths()).toEqual(['map.webp']);
  });

  it('applies an image rename to the pages when no note is sent', async () => {
    const referencing = note('Alpha', '<img src="/assets/map.png" alt="map">');
    await publish([firstNotes[0], referencing, firstNotes[2]], ALL);
    await expect(read('blog/alpha.html')).resolves.toContain('/assets/map.png');

    await publish([], ALL, { assets: [image] });

    await expect(read('blog/alpha.html')).resolves.toContain('/assets/map.webp');
  });

  it('keeps the mail links of a custom index', async () => {
    const home = note('Home', 'Write to [us](mailto:team@example.com).');

    await publish([home, firstNotes[1]], [HOME, ALPHA]);
    await publish([], [HOME, ALPHA]);

    await expect(read('blog/index.html')).resolves.toContain('href="mailto:team@example.com"');
  });

  it.each([
    ['no note sent', [] as PublishableNote[]],
    ['another note sent', [note('Alpha', 'Alpha was edited.')]],
  ])('applies an image rename to the reused index text, with %s', async (_case, sent) => {
    const home = note('Home', '<img src="/assets/map.png" alt="map">');
    await publish([home, firstNotes[1], firstNotes[2]], ALL);

    await publish(sent, ALL, { assets: [image] });

    await expect(read('blog/index.html')).resolves.toContain('/assets/map.webp');
  });

  it('applies an image rename to the pages that are kept while another note is sent', async () => {
    const referencing = note('Alpha', '<img src="/assets/map.png" alt="map">');
    await publish([firstNotes[0], referencing, firstNotes[2]], ALL);

    await publish([note('Beta', 'Beta was edited.')], ALL, { assets: [image] });

    await expect(read('blog/alpha.html')).resolves.toContain('/assets/map.webp');
  });

  it('applies an image rename to the manifest of the kept pages', async () => {
    await publish(firstNotes, ALL);
    const storage = new ManifestFileSystem(contentRoot, silentLogger);
    const before = await storage.load();
    const alpha = before!.pages.find((page) => page.vaultPath === ALPHA)!;
    alpha.coverImage = '/assets/map.png';
    await storage.save(before!);

    await publish([], ALL, { assets: [image] });

    const after = await storage.load();
    expect(after!.pages.find((page) => page.vaultPath === ALPHA)!.coverImage).toBe(
      '/assets/map.webp'
    );
  });

  it.each([
    ['no note sent', false],
    ['one of the two notes sent', true],
  ])('follows two files that traded their names, once, with %s', async (_case, resend) => {
    const link = (title: string, file: string, text = 'link') =>
      note(title, `<a href="/assets/${file}">${text}</a>`);
    await publish([firstNotes[0], link('Alpha', 'a.pdf'), link('Beta', 'b.pdf')], ALL);
    const storage = new ManifestFileSystem(contentRoot, silentLogger);
    const before = await storage.load();
    before!.pages.find((page) => page.vaultPath === BETA)!.coverImage = '/assets/b.pdf';
    await storage.save(before!);

    await publish(resend ? [link('Alpha', 'a.pdf', 'edited')] : [], ALL, {
      renames: { 'a.pdf': 'b.pdf', 'b.pdf': 'a.pdf' },
    });

    await expect(read('blog/alpha.html')).resolves.toContain('href="/assets/b.pdf"');
    await expect(read('blog/beta.html')).resolves.toContain('href="/assets/a.pdf"');
    const after = await storage.load();
    expect(after!.pages.find((page) => page.vaultPath === BETA)!.coverImage).toBe('/assets/a.pdf');
  });

  it('keeps the custom index text when the finalization stops after the promotion', async () => {
    await publish(firstNotes, ALL);
    const rebuild = jest
      .spyOn(
        SessionFinalizationJobService.prototype as unknown as {
          rebuildProductionHtmlIndexes: () => Promise<void>;
        },
        'rebuildProductionHtmlIndexes'
      )
      .mockRejectedValueOnce(new Error('stopped'));

    await expect(publish([note('Alpha', 'Alpha was edited.')], ALL)).rejects.toThrow('stopped');
    await replay();

    await expect(read('blog/index.html')).resolves.toContain('Welcome text of the folder.');
    rebuild.mockRestore();
  });

  it('removes most of the pages once the publisher confirms it', async () => {
    await publish(firstNotes, ALL);
    await expect(publish([], [HOME])).rejects.toThrow('MASS_DELETE');

    const job = await publish([], [HOME], { allowMassDelete: true });

    expect(job?.status).toBe('completed');
    expect(await pageVaultPaths()).toEqual([HOME]);
  });

  describe('base pages', () => {
    const BASE = 'Vault/Blog/Books.base';
    const basePage = { ...note('Books', 'Table of books.'), vaultPath: BASE };

    it('keeps the page of a base that is not sent again', async () => {
      await publish([...firstNotes, basePage], [...ALL, BASE]);

      await publish([], [...ALL, BASE]);

      await expect(read('blog/books.html')).resolves.toContain('Table of books.');
    });

    it('removes the page of a failed base and keeps the notes', async () => {
      await publish([...firstNotes, basePage], [...ALL, BASE]);

      const job = await publish([], ALL);

      expect(job?.status).toBe('completed');
      await expect(read('blog/books.html')).rejects.toThrow();
      expect(await pageVaultPaths()).toEqual([ALPHA, BETA, HOME]);
    });
  });
});
