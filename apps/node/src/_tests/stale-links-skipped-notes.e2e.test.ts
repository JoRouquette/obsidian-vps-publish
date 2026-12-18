import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  buildUploadSessionNotes,
  CreateSessionHandler,
  EvaluateIgnoreRulesHandler,
  FinishSessionHandler,
  NotesMapper,
  ParseContentHandler,
  UploadNotesHandler,
} from '@core-application';
import { deterministicTransformParityIgnoreRules } from '@core-application/_tests/fixtures/deterministic-transform-parity.fixture';
import { DetectAssetsService } from '@core-application/vault-parsing/services/detect-assets.service';
import { DetectLeafletBlocksService } from '@core-application/vault-parsing/services/detect-leaflet-blocks.service';
import { NormalizeFrontmatterService } from '@core-application/vault-parsing/services/normalize-frontmatter.service';
import { RemoveNoPublishingMarkerService } from '@core-application/vault-parsing/services/remove-no-publishing-marker.service';
import { RenderInlineDataviewService } from '@core-application/vault-parsing/services/render-inline-dataview.service';
import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';

import { FileSystemSessionRepository } from '../infra/filesystem/file-system-session.repository';
import { ManifestFileSystem } from '../infra/filesystem/manifest-file-system';
import { NotesFileSystemStorage } from '../infra/filesystem/notes-file-system.storage';
import {
  SessionNotesFileStorage,
  sessionNotesRoot,
} from '../infra/filesystem/session-notes-file.storage';
import { StagingManager } from '../infra/filesystem/staging-manager';
import { UploadSessionNoteDto } from '../infra/http/express/dto/upload-notes.dto';
import { UuidIdGenerator } from '../infra/id/uuid-id.generator';
import { CalloutRendererService } from '../infra/markdown/callout-renderer.service';
import { MarkdownItRenderer } from '../infra/markdown/markdown-it.renderer';
import { SessionFinalizationJobService } from '../infra/sessions/session-finalization-job.service';
import { SessionFinalizerService } from '../infra/sessions/session-finalizer.service';

const pipelineSignature = { version: '1.0.0', renderSettingsHash: 'settings-hash' } as any;

describe('Skipped notes keep valid links when other notes change', () => {
  let tempDir: string;

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'stale-links-'));
  });

  afterEach(async () => {
    await fs.rm(tempDir, { recursive: true, force: true });
  });
  const noopLogger = {
    child() {
      return this;
    },
    debug() {
      return undefined;
    },
    info() {
      return undefined;
    },
    warn() {
      return undefined;
    },
    error() {
      return undefined;
    },
  } as any;

  function buildParseHandler() {
    return new ParseContentHandler(
      new NormalizeFrontmatterService(noopLogger),
      new EvaluateIgnoreRulesHandler(deterministicTransformParityIgnoreRules, noopLogger),
      new NotesMapper(),
      new RenderInlineDataviewService(noopLogger),
      new DetectLeafletBlocksService(noopLogger),
      new RemoveNoPublishingMarkerService(noopLogger),
      new DetectAssetsService(noopLogger),
      noopLogger
    );
  }

  async function createEnvironment() {
    const contentRoot = path.join(tempDir, 'content');
    const assetsRoot = path.join(tempDir, 'assets');
    const sessionsRoot = path.join(tempDir, 'sessions');
    await fs.mkdir(contentRoot, { recursive: true });
    await fs.mkdir(assetsRoot, { recursive: true });
    await fs.mkdir(sessionsRoot, { recursive: true });

    const sessionRepository = new FileSystemSessionRepository(sessionsRoot);
    const manifestFileSystem = new ManifestFileSystem(contentRoot);
    const markdownRenderer = new MarkdownItRenderer(new CalloutRendererService(), undefined);
    const stagingManager = new StagingManager(contentRoot, assetsRoot);
    const sessionNotesStorage = new SessionNotesFileStorage(contentRoot);
    const sessionFinalizer = new SessionFinalizerService(
      sessionNotesStorage,
      stagingManager,
      markdownRenderer,
      (sessionId) => new NotesFileSystemStorage(path.join(contentRoot, '.staging', sessionId)),
      (sessionId) => new ManifestFileSystem(path.join(contentRoot, '.staging', sessionId)),
      sessionRepository,
      undefined
    );

    return {
      contentRoot,
      manifestFileSystem,
      createSessionHandler: new CreateSessionHandler(
        new UuidIdGenerator(),
        sessionRepository,
        manifestFileSystem,
        undefined
      ),
      uploadNotesHandler: new UploadNotesHandler(
        markdownRenderer,
        (sessionId) => new NotesFileSystemStorage(path.join(contentRoot, '.staging', sessionId)),
        (sessionId) => new ManifestFileSystem(path.join(contentRoot, '.staging', sessionId)),
        undefined,
        sessionNotesStorage
      ),
      finishSessionHandler: new FinishSessionHandler(sessionRepository),
      finalizationJobService: new SessionFinalizationJobService(
        sessionFinalizer,
        stagingManager,
        sessionRepository,
        undefined,
        1
      ),
    };
  }

  async function waitForJob(
    finalizationJobService: SessionFinalizationJobService,
    jobId: string
  ): Promise<void> {
    for (let i = 0; i < 400; i++) {
      const job = finalizationJobService.getJobStatus(jobId);
      if (!job) throw new Error('Job not found');
      if (job.status === 'completed') return;
      if (job.status === 'failed') throw new Error(job.error ?? 'Finalization failed');
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    throw new Error('Timed out waiting for finalization');
  }

  async function waitForRelease(contentRoot: string, sessionId: string): Promise<void> {
    const gone = (target: string) =>
      fs.access(target).then(
        () => false,
        () => true
      );
    const targets = [
      path.join(contentRoot, '.staging', sessionId),
      sessionNotesRoot(contentRoot, sessionId),
    ];
    for (let i = 0; i < 250; i++) {
      if ((await Promise.all(targets.map(gone))).every(Boolean)) return;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    throw new Error('Timed out waiting for the release of the session resources');
  }

  const folder = {
    id: 'guides',
    vaultFolder: 'Vault/Guides',
    routeBase: '/guides',
    vpsId: 'vps',
    ignoredCleanupRuleIds: [],
  };

  const note = (name: string, content: string) => ({
    noteId: name,
    title: name,
    vaultPath: `Vault/Guides/${name}.md`,
    relativePath: `${name}.md`,
    content,
    frontmatter: { publish: true } as any,
    folderConfig: folder,
  });

  /**
   * One publication as the plugin runs it: only `uploaded` notes are sent, while `inventory` lists
   * every note that is still in the vault.
   */
  async function publishBatch(
    env: Awaited<ReturnType<typeof createEnvironment>>,
    uploaded: ReturnType<typeof note>[],
    inventory: ReturnType<typeof note>[]
  ) {
    const parsed = await buildParseHandler().handle(uploaded as any);
    const created = await env.createSessionHandler.handle({
      notesPlanned: uploaded.length,
      assetsPlanned: 0,
      batchConfig: { maxBytesPerRequest: 1024 * 1024 },
      ignoreRules: deterministicTransformParityIgnoreRules,
      pipelineSignature,
    });
    const received = buildUploadSessionNotes(parsed).map((entry) =>
      UploadSessionNoteDto.parse(JSON.parse(JSON.stringify(entry)))
    );
    await env.uploadNotesHandler.handle({ sessionId: created.sessionId, notes: received as any });
    await env.finishSessionHandler.handle({
      sessionId: created.sessionId,
      notesProcessed: uploaded.length,
      assetsProcessed: 0,
      vaultPaths: inventory.map((entry) => entry.vaultPath),
    });
    const jobId = await env.finalizationJobService.queueFinalization(created.sessionId);
    await waitForJob(env.finalizationJobService, jobId);
    await waitForRelease(env.contentRoot, created.sessionId);
  }

  async function publishedHtml(
    env: Awaited<ReturnType<typeof createEnvironment>>,
    name: string
  ): Promise<string> {
    const manifest = await env.manifestFileSystem.load();
    const page = manifest?.pages.find((entry) => entry.vaultPath === `Vault/Guides/${name}.md`);
    expect(page).toBeDefined();
    return fs.readFile(
      path.join(env.contentRoot, `${page!.route.replace(/^\/+/, '')}.html`),
      'utf-8'
    );
  }

  it('fixes the unavailable link of a skipped note when its target is created later', async () => {
    const env = await createEnvironment();
    const a = note('Alpha', 'Voir [[Gamma]] pour la suite.');
    const b = note('Beta', 'Page sans lien.');
    await publishBatch(env, [a, b], [a, b]);
    expect(await publishedHtml(env, 'Alpha')).toContain('wikilink-unresolved');

    const c = note('Gamma', 'Nouvelle page.');
    await publishBatch(env, [c], [a, b, c]);

    const html = await publishedHtml(env, 'Alpha');
    expect(html).not.toContain('wikilink-unresolved');
    expect(html).toMatch(/href="[^"]*\/gamma"/i);
  });

  it('turns a link to a deleted note into an unavailable link in a skipped note', async () => {
    const env = await createEnvironment();
    const a = note('Alpha', 'Voir [[Beta]] pour le détail.');
    const b = note('Beta', 'Page ciblée.');
    const d = note('Delta', 'Autre page.');
    await publishBatch(env, [a, b, d], [a, b, d]);
    expect(await publishedHtml(env, 'Alpha')).toMatch(/href="[^"]*\/beta"/i);

    const editedDelta = note('Delta', 'Autre page modifiée.');
    await publishBatch(env, [editedDelta], [a, editedDelta]);

    const html = await publishedHtml(env, 'Alpha');
    expect(html).not.toMatch(/href="[^"]*\/beta"/i);
    expect(html).toContain('Beta');
  });

  it('does not point a skipped note to the old route of a moved note', async () => {
    const env = await createEnvironment();
    const a = note('Alpha', 'Voir [[Beta]] pour le détail.');
    const b = note('Beta', 'Page déplacée.');
    await publishBatch(env, [a, b], [a, b]);

    const moved = {
      ...b,
      vaultPath: 'Vault/Guides/Archive/Beta.md',
      relativePath: 'Archive/Beta.md',
    };
    await publishBatch(env, [moved], [a, moved]);

    const html = await publishedHtml(env, 'Alpha');
    expect(html).not.toMatch(/href="[^"]*\/guides\/beta"/i);
    expect(html).toMatch(/href="[^"]*\/archive\/beta"/i);
  });
  it('leaves the published HTML of a skipped note untouched when nothing it links to changed', async () => {
    const env = await createEnvironment();
    const a = note('Alpha', 'Voir [[Beta]] et [[Inconnue]].');
    const b = note('Beta', 'Page ciblée.');
    await publishBatch(env, [a, b], [a, b]);
    const before = await publishedHtml(env, 'Alpha');

    const editedBeta = note('Beta', 'Page ciblée modifiée.');
    await publishBatch(env, [editedBeta], [a, editedBeta]);

    expect(await publishedHtml(env, 'Alpha')).toBe(before);
  });

  it('keeps the written anchor of a validated skipped note when a heading of the target is renamed', async () => {
    const env = await createEnvironment();
    const a = note('Alpha', 'Voir [[Beta#Ancien titre]] et [[Gamma]] pour le détail.');
    const b = note('Beta', '# Ancien titre\n\nTexte.');
    await publishBatch(env, [a, b], [a, b]);
    expect(await publishedHtml(env, 'Beta')).toMatch(/id="ancien-titre"/);
    const before = await publishedHtml(env, 'Alpha');
    expect(before).toMatch(/href="[^"]*\/beta#ancien-titre"/i);
    expect(before).toContain('wikilink-unresolved');

    // Creating Gamma makes Alpha a page that the session copies and validates again.
    const renamed = note('Beta', '# Nouveau titre\n\nTexte.');
    const c = note('Gamma', 'Nouvelle page.');
    await publishBatch(env, [renamed, c], [a, renamed, c]);

    const betaHtml = await publishedHtml(env, 'Beta');
    expect(betaHtml).toMatch(/id="nouveau-titre"/);
    expect(betaHtml).not.toMatch(/id="ancien-titre"/);
    const html = await publishedHtml(env, 'Alpha');
    expect(html).toMatch(/href="[^"]*\/gamma"/i);
    expect(html).not.toContain('wikilink-unresolved');
    expect(html).toMatch(/href="[^"]*\/beta#ancien-titre"/i);
  });
});
