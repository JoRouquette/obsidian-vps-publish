/**
 * Repro: incremental publication where a changed note links to an unchanged note.
 *
 * Publication 1 publishes Alpha and Beta. Publication 2 only uploads Alpha (its content
 * changed), because the plugin skips Beta (same source hash). Alpha still links to Beta,
 * which is still published, so the link must stay resolved in the production HTML.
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

function note(noteId: string, title: string, content: string): PublishableNote {
  return {
    noteId,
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

describe('Incremental publication - link to an unchanged note', () => {
  let tmpDir: string;
  let contentRoot: string;

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'incremental-links-'));
    contentRoot = path.join(tmpDir, 'content');
    await fs.mkdir(contentRoot, { recursive: true });
    await fs.mkdir(path.join(tmpDir, 'assets'), { recursive: true });
    await fs.mkdir(path.join(tmpDir, 'sessions'), { recursive: true });
  });

  afterEach(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  const runScenario = async (secondInventory: string[] | undefined): Promise<string> => {
    const assetsRoot = path.join(tmpDir, 'assets');
    const stagingManager = new StagingManager(contentRoot, assetsRoot, silentLogger);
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

    const publish = async (
      notes: PublishableNote[],
      inventory: string[] | undefined
    ): Promise<void> => {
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
        vaultPaths: inventory,
      });
      const jobId = await jobs.queueFinalization(started.sessionId);
      const job = await jobs.waitForJob(jobId, 60_000);
      expect(job?.status).toBe('completed');
    };

    // Publication 1: both notes
    await publish(
      [
        note('alpha', 'Alpha', 'Alpha links to [[Beta]].'),
        note('beta', 'Beta', 'Beta is a stable note.'),
      ],
      ['Vault/Blog/Alpha.md', 'Vault/Blog/Beta.md']
    );

    // Publication 2: only Alpha changed, Beta is skipped by the plugin
    await publish(
      [note('alpha', 'Alpha', 'Alpha was edited and still links to [[Beta]].')],
      secondInventory
    );

    const htmlFiles = await listHtmlFiles(contentRoot);
    let alphaHtml = '';
    for (const file of htmlFiles) {
      const html = await fs.readFile(file, 'utf8');
      if (html.includes('Alpha was edited')) {
        alphaHtml = html;
      }
    }

    return alphaHtml;
  };

  it('keeps the link from a changed note to an unchanged published note resolved', async () => {
    const alphaHtml = await runScenario(['Vault/Blog/Alpha.md', 'Vault/Blog/Beta.md']);

    expect(alphaHtml).not.toBe('');
    expect(alphaHtml).toMatch(/<a [^>]*href="[^"]*beta[^"]*"/i);
  }, 90_000);

  it('does not resolve a link to an unchanged note when the finish carries no inventory', async () => {
    const alphaHtml = await runScenario(undefined);

    expect(alphaHtml).not.toBe('');
    expect(alphaHtml).not.toMatch(/<a [^>]*href="[^"]*beta[^"]*"/i);
  }, 90_000);

  it('does not resolve a link to a note that left the vault', async () => {
    const alphaHtml = await runScenario(['Vault/Blog/Alpha.md']);

    expect(alphaHtml).not.toBe('');
    expect(alphaHtml).not.toMatch(/<a [^>]*href="[^"]*beta[^"]*"/i);
  }, 90_000);
});
