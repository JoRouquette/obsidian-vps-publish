/**
 * Incremental publication: the plugin only uploads the notes whose source changed, so the
 * staging of a session holds a part of the vault. The promotion must keep the published notes
 * that are still in the vault (listed in the vault inventory sent at finish) and remove only
 * those that left it.
 */

import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { CreateSessionHandler, FinishSessionHandler, UploadNotesHandler } from '@core-application';
import { type LoggerPort, LogLevel, type PublishableNote } from '@core-domain';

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

function note(
  noteId: string,
  title: string,
  content: string,
  routeBase = folderConfig.routeBase
): PublishableNote {
  return {
    noteId,
    title,
    vaultPath: `Vault/Blog/${title}.md`,
    relativePath: `${title}.md`,
    content,
    frontmatter: { flat: { publish: true }, nested: {}, tags: [] },
    folderConfig: { ...folderConfig, routeBase },
    publishedAt: new Date('2025-01-01T00:00:00.000Z'),
    eligibility: { isPublishable: true },
    routing: { slug: '', path: '', routeBase: '', fullPath: '' },
  } as unknown as PublishableNote;
}

async function listHtmlFiles(dir: string): Promise<string[]> {
  const out: string[] = [];
  for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === '.staging') continue;
      out.push(...(await listHtmlFiles(full)));
    } else if (entry.name.endsWith('.html')) {
      out.push(full);
    }
  }
  return out;
}

describe('Incremental publication - unchanged published notes', () => {
  let tmpDir: string;
  let contentRoot: string;
  let publish: (notes: PublishableNote[], vaultPaths: string[]) => Promise<void>;

  const publishedVaultPaths = async (): Promise<string[]> => {
    const manifest = JSON.parse(
      await fs.readFile(path.join(contentRoot, '_manifest.json'), 'utf8')
    ) as { pages: { vaultPath?: string }[] };
    return manifest.pages.map((page) => page.vaultPath ?? '');
  };

  const publishedHtml = async (): Promise<string> =>
    (await Promise.all((await listHtmlFiles(contentRoot)).map((f) => fs.readFile(f, 'utf8')))).join(
      '\n'
    );

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'incremental-pages-'));
    contentRoot = path.join(tmpDir, 'content');
    await fs.mkdir(contentRoot, { recursive: true });
    await fs.mkdir(path.join(tmpDir, 'assets'), { recursive: true });
    await fs.mkdir(path.join(tmpDir, 'sessions'), { recursive: true });

    const stagingManager = new StagingManager(
      contentRoot,
      path.join(tmpDir, 'assets'),
      silentLogger
    );
    const sessionRepository = new FileSystemSessionRepository(path.join(tmpDir, 'sessions'));
    const sessionNotesStorage = new SessionNotesFileStorage(contentRoot, silentLogger);
    const markdownRenderer = new MarkdownItRenderer(new CalloutRendererService(), silentLogger);
    const manifestStorage = new ManifestFileSystem(contentRoot, silentLogger);
    const stagingNotes = (sid: string): NotesFileSystemStorage =>
      new NotesFileSystemStorage(stagingManager.contentStagingPath(sid), silentLogger);
    const stagingManifest = (sid: string): ManifestFileSystem =>
      new ManifestFileSystem(stagingManager.contentStagingPath(sid), silentLogger);

    const createSession = new CreateSessionHandler(
      new UuidIdGenerator(),
      sessionRepository,
      manifestStorage,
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
    const finishSession = new FinishSessionHandler(sessionRepository);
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
      1
    );

    publish = async (notes, vaultPaths) => {
      const started = await createSession.handle({
        notesPlanned: notes.length,
        assetsPlanned: 0,
        batchConfig: { maxBytesPerRequest: 1_000_000 },
        ignoreRules: [],
        ignoredTags: [],
        folderDisplayNames: { 'Vault/Blog': 'Blog' },
        pipelineSignature: { version: 'repro', renderSettingsHash: 'repro' },
        deduplicationEnabled: true,
      });
      await uploadNotes.handle({ sessionId: started.sessionId, notes, cleanupRules: [] });
      await finishSession.handle({
        sessionId: started.sessionId,
        notesProcessed: notes.length,
        assetsProcessed: 0,
        vaultPaths,
      });
      const jobId = await jobs.queueFinalization(started.sessionId);
      const job = await jobs.waitForJob(jobId, 60_000);
      expect(job?.status).toBe('completed');
    };

    // Publication 1: both notes.
    await publish(
      [
        note('alpha', 'Alpha', 'Alpha is the first note.'),
        note('beta', 'Beta', 'Beta is a stable note.'),
      ],
      ['Vault/Blog/Alpha.md', 'Vault/Blog/Beta.md']
    );
  }, 90_000);

  afterEach(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  });

  // The plugin generates a new noteId on every publication: an unchanged page can only be
  // matched with its vault path.
  const editedAlpha = (): PublishableNote => note('alpha-2', 'Alpha', 'Alpha was edited.');

  it('keeps an unchanged note that is still in the vault', async () => {
    await publish([editedAlpha()], ['Vault/Blog/Alpha.md', 'Vault/Blog/Beta.md']);

    const vaultPaths = await publishedVaultPaths();
    expect(vaultPaths).toContain('Vault/Blog/Beta.md');
    expect(vaultPaths.filter((p) => p === 'Vault/Blog/Alpha.md')).toHaveLength(1);
    const html = await publishedHtml();
    expect(html).toContain('Beta is a stable note');
    expect(html).toContain('Alpha was edited');
  }, 90_000);

  it('drops the links to a removed note when nothing is sent', async () => {
    await publish(
      [note('alpha-3', 'Alpha', 'Alpha points to [[Beta]].')],
      ['Vault/Blog/Alpha.md', 'Vault/Blog/Beta.md']
    );
    const linked = await publishedHtml();

    await publish([], ['Vault/Blog/Alpha.md']);

    expect(linked).toMatch(/href="\/blog\/beta"/);
    expect(await publishedVaultPaths()).toEqual(['Vault/Blog/Alpha.md']);
    expect(await publishedHtml()).not.toMatch(/href="\/blog\/beta"/);
  }, 90_000);

  it('removes a note that is no longer in the vault inventory', async () => {
    await publish([editedAlpha()], ['Vault/Blog/Alpha.md']);

    expect(await publishedVaultPaths()).toEqual(['Vault/Blog/Alpha.md']);
    expect(await publishedHtml()).not.toContain('Beta is a stable note');
  }, 90_000);

  it('replaces the page of a note that is re-uploaded under another route', async () => {
    await publish(
      [note('alpha-2', 'Alpha', 'Alpha moved to another route.', '/journal')],
      ['Vault/Blog/Alpha.md', 'Vault/Blog/Beta.md']
    );

    const manifest = JSON.parse(
      await fs.readFile(path.join(contentRoot, '_manifest.json'), 'utf8')
    ) as { pages: { vaultPath?: string; route: string }[] };
    const alphaPages = manifest.pages.filter((page) => page.vaultPath === 'Vault/Blog/Alpha.md');
    expect(alphaPages).toHaveLength(1);
    expect(alphaPages[0].route.startsWith('/journal')).toBe(true);
    expect(manifest.pages.map((page) => page.vaultPath)).toContain('Vault/Blog/Beta.md');
    const html = await publishedHtml();
    expect(html).not.toContain('Alpha is the first note');
    expect(html).toContain('Alpha moved to another route');
  }, 90_000);
});
