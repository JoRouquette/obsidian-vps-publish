import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  buildUploadSessionNotes,
  CreateSessionHandler,
  DeterministicNoteTransformsService,
  EvaluateIgnoreRulesHandler,
  FinishSessionHandler,
  NotesMapper,
  ParseContentHandler,
  UploadNotesHandler,
} from '@core-application';
import {
  deterministicTransformParityFixtures,
  deterministicTransformParityIgnoreRules,
} from '@core-application/_tests/fixtures/deterministic-transform-parity.fixture';
import { DetectAssetsService } from '@core-application/vault-parsing/services/detect-assets.service';
import { DetectLeafletBlocksService } from '@core-application/vault-parsing/services/detect-leaflet-blocks.service';
import { NormalizeFrontmatterService } from '@core-application/vault-parsing/services/normalize-frontmatter.service';
import { RemoveNoPublishingMarkerService } from '@core-application/vault-parsing/services/remove-no-publishing-marker.service';
import { RenderInlineDataviewService } from '@core-application/vault-parsing/services/render-inline-dataview.service';
import { type Manifest, type PublishableNote } from '@core-domain';
import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';

import { FileSystemSessionRepository } from '../infra/filesystem/file-system-session.repository';
import { ManifestFileSystem } from '../infra/filesystem/manifest-file-system';
import { NotesFileSystemStorage } from '../infra/filesystem/notes-file-system.storage';
import {
  SessionNotesFileStorage,
  sessionNotesRoot,
} from '../infra/filesystem/session-notes-file.storage';
import { StagingManager } from '../infra/filesystem/staging-manager';
import { UuidIdGenerator } from '../infra/id/uuid-id.generator';
import { CalloutRendererService } from '../infra/markdown/callout-renderer.service';
import { MarkdownItRenderer } from '../infra/markdown/markdown-it.renderer';
import { SessionFinalizationJobService } from '../infra/sessions/session-finalization-job.service';
import { SessionFinalizerService } from '../infra/sessions/session-finalizer.service';

describe('Deterministic note transform finalization', () => {
  let tempDir: string;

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

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'deterministic-transforms-'));
  });

  afterEach(async () => {
    await fs.rm(tempDir, { recursive: true, force: true });
  });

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

  async function createEnvironment(name: string) {
    const root = path.join(tempDir, name);
    const contentRoot = path.join(root, 'content');
    const assetsRoot = path.join(root, 'assets');
    const sessionsRoot = path.join(root, 'sessions');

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
    const finalizationJobService = new SessionFinalizationJobService(
      sessionFinalizer,
      stagingManager,
      sessionRepository,
      undefined,
      1
    );

    return {
      contentRoot,
      sessionFinalizer,
      stagingManager,
      sessionRepository,
      createJobService: () =>
        new SessionFinalizationJobService(
          sessionFinalizer,
          stagingManager,
          sessionRepository,
          undefined,
          1
        ),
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
      finalizationJobService,
      manifestFileSystem,
    };
  }

  async function waitForJob(
    finalizationJobService: SessionFinalizationJobService,
    jobId: string
  ): Promise<void> {
    await new Promise<void>((resolve, reject) => {
      const timeoutId = setTimeout(() => {
        clearInterval(poll);
        reject(new Error('Timed out waiting for finalization'));
      }, 10000);

      const poll = setInterval(() => {
        const job = finalizationJobService.getJobStatus(jobId);
        if (!job) {
          clearInterval(poll);
          clearTimeout(timeoutId);
          reject(new Error('Job not found'));
          return;
        }

        if (job.status === 'completed') {
          clearInterval(poll);
          clearTimeout(timeoutId);
          resolve();
          return;
        }

        if (job.status === 'failed') {
          clearInterval(poll);
          clearTimeout(timeoutId);
          reject(new Error(job.error ?? 'Finalization failed'));
        }
      }, 50);
    });
  }

  /**
   * `completed` is recorded before the raw notes and the staging are released: wait for the
   * release too, so that nothing still writes in the folder when the test cleans it up.
   */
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

  async function readPublishedHtml(
    contentRoot: string,
    manifest: Manifest | null
  ): Promise<Record<string, string>> {
    const htmlByRoute: Record<string, string> = {};

    for (const page of manifest?.pages ?? []) {
      const segments = page.route.split('/').filter(Boolean);
      const htmlPath = path.join(contentRoot, ...segments.slice(0, -1), `${segments.at(-1)}.html`);
      htmlByRoute[page.route] = await fs.readFile(htmlPath, 'utf8');
    }

    return htmlByRoute;
  }

  function simplifyExpected(notes: PublishableNote[]) {
    return notes
      .map((note) => ({
        id: note.noteId,
        title: note.title,
        route: note.routing.fullPath,
        aliases: Array.isArray(note.frontmatter.flat.aliases)
          ? note.frontmatter.flat.aliases
          : typeof note.frontmatter.flat.aliases === 'string'
            ? [note.frontmatter.flat.aliases]
            : [],
      }))
      .sort((left, right) => left.route.localeCompare(right.route));
  }

  function simplifyManifest(manifest: Manifest | null) {
    return (manifest?.pages ?? [])
      .map((page) => ({
        id: page.id,
        title: page.title,
        route: page.route,
        aliases: page.aliases ?? [],
      }))
      .sort((left, right) => left.route.localeCompare(right.route));
  }

  async function publishScenario(
    envName: string,
    notes: PublishableNote[],
    ignoredFrontmatterKeys?: string[]
  ) {
    const env = await createEnvironment(envName);
    const createResult = await env.createSessionHandler.handle({
      notesPlanned: notes.length,
      assetsPlanned: 0,
      batchConfig: { maxBytesPerRequest: 1024 * 1024 },
      ignoreRules: deterministicTransformParityIgnoreRules,
      ignoredFrontmatterKeys,
    });

    await env.uploadNotesHandler.handle({
      sessionId: createResult.sessionId,
      notes: buildUploadSessionNotes(notes),
    });

    await env.finishSessionHandler.handle({
      sessionId: createResult.sessionId,
      notesProcessed: notes.length,
      assetsProcessed: 0,
    });

    const jobId = await env.finalizationJobService.queueFinalization(createResult.sessionId);
    await waitForJob(env.finalizationJobService, jobId);
    await waitForRelease(env.contentRoot, createResult.sessionId);

    const manifest = await env.manifestFileSystem.load();
    return {
      manifest,
      htmlByRoute: await readPublishedHtml(env.contentRoot, manifest),
    };
  }

  describe('ignoredFrontmatterKeys', () => {
    async function buildMaskedNote(): Promise<PublishableNote> {
      const [prepared] = await buildParseHandler().handle([
        {
          ...deterministicTransformParityFixtures[0].notes[0],
          noteId: 'masked-e2e',
          content: 'Body: `= this.secret` / `= this.meta.internal` / `= this.visible`',
          frontmatter: {
            tags: [],
            // The parse step rebuilds `nested` from `flat`: both carry the full structure.
            flat: {
              secret: 'zz-hidden-secret',
              visible: 'zz-visible-value',
              aliases: ['Zz Alias'],
              meta: { internal: 'zz-hidden-deep', public: 'zz-visible-deep' },
            },
            nested: {
              secret: 'zz-hidden-secret',
              visible: 'zz-visible-value',
              aliases: ['Zz Alias'],
              meta: { internal: 'zz-hidden-deep', public: 'zz-visible-deep' },
            },
          },
        },
      ]);
      return prepared;
    }

    it('hides the listed keys in the properties card and inline queries, keeps the pipeline data', async () => {
      const note = await buildMaskedNote();

      const control = await publishScenario('masked-control', [note]);
      const masked = await publishScenario('masked-keys', [note], ['SECRET', 'meta.internal']);

      const controlHtml = Object.values(control.htmlByRoute).join('\n');
      const maskedHtml = Object.values(masked.htmlByRoute).join('\n');

      // Witness: without exclusion the values are published (card and inline).
      expect(controlHtml).toContain('zz-hidden-secret');
      expect(controlHtml).toContain('zz-hidden-deep');

      expect(maskedHtml).not.toContain('zz-hidden-secret');
      expect(maskedHtml).not.toContain('zz-hidden-deep');
      expect(maskedHtml).toContain('zz-visible-value');
      expect(maskedHtml).toContain('zz-visible-deep');

      // Pipeline data untouched: aliases still reach the manifest.
      expect(masked.manifest?.pages.flatMap((page) => page.aliases ?? [])).toContain('Zz Alias');
      expect(note.frontmatter.nested.secret).toBe('zz-hidden-secret');
    });
  });

  for (const fixture of deterministicTransformParityFixtures) {
    it(`publishes the canonical deterministic output for ${fixture.id}`, async () => {
      const preparedNotes = await buildParseHandler().handle(fixture.notes);
      const expectedNotes = await new DeterministicNoteTransformsService(noopLogger).process(
        preparedNotes,
        {
          deduplicationEnabled: true,
          ignoreRulesAlreadyApplied: true,
        }
      );

      const result = await publishScenario(fixture.id, preparedNotes);

      expect(simplifyManifest(result.manifest)).toEqual(simplifyExpected(expectedNotes));
      expect(Object.keys(result.htmlByRoute).sort()).toEqual(
        expectedNotes.map((note) => note.routing.fullPath).sort()
      );

      for (const note of expectedNotes) {
        expect(result.htmlByRoute[note.routing.fullPath]).toContain(note.title);
        expect(result.htmlByRoute[note.routing.fullPath]).not.toContain('```dataview');
      }

      for (const ignoredNoteId of fixture.ignoredNoteIds) {
        expect(result.manifest?.pages.some((page) => page.id === ignoredNoteId)).toBe(false);
      }
    });
  }

  describe('durability of the raw notes', () => {
    const exists = async (target: string) =>
      fs.access(target).then(
        () => true,
        () => false
      );

    async function uploadFixture(envName: string) {
      const env = await createEnvironment(envName);
      const fixture = deterministicTransformParityFixtures[0];
      const prepared = await buildParseHandler().handle(fixture.notes);
      const createResult = await env.createSessionHandler.handle({
        notesPlanned: prepared.length,
        assetsPlanned: 0,
        batchConfig: { maxBytesPerRequest: 1024 * 1024 },
        ignoreRules: deterministicTransformParityIgnoreRules,
      });
      await env.uploadNotesHandler.handle({
        sessionId: createResult.sessionId,
        notes: buildUploadSessionNotes(prepared),
      });
      await env.finishSessionHandler.handle({
        sessionId: createResult.sessionId,
        notesProcessed: prepared.length,
        assetsProcessed: 0,
      });
      return { env, sessionId: createResult.sessionId, count: prepared.length };
    }

    it('keeps the raw notes through a rebuild, so that an interrupted session can be replayed', async () => {
      const { env, sessionId, count } = await uploadFixture('keeps-notes');
      const notesRoot = sessionNotesRoot(env.contentRoot, sessionId);

      await env.sessionFinalizer.rebuildFromStored(sessionId);

      expect(await exists(notesRoot)).toBe(true);
      const storage = new SessionNotesFileStorage(env.contentRoot);
      expect(await storage.loadAll(sessionId)).toHaveLength(count);
    });

    /** Relative path and content of every file under a folder, sorted. */
    async function snapshotTree(root: string, dir = root): Promise<Array<[string, string]>> {
      const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
      const files: Array<[string, string]> = [];
      for (const entry of entries) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          files.push(...(await snapshotTree(root, full)));
        } else {
          files.push([path.relative(root, full), await fs.readFile(full, 'utf8')]);
        }
      }
      return files.sort((left, right) => left[0].localeCompare(right[0]));
    }

    it('rebuilds the same session twice into the same staging (replay after an interruption)', async () => {
      const { env, sessionId } = await uploadFixture('replay-twice');
      const staged = env.stagingManager.contentStagingPath(sessionId);
      const pages = (entries: Array<[string, string]>) =>
        entries.filter(([name]) => name.endsWith('.html'));

      await env.sessionFinalizer.rebuildFromStored(sessionId);
      const first = await snapshotTree(staged);
      await env.sessionFinalizer.rebuildFromStored(sessionId);
      const second = await snapshotTree(staged);

      expect(first.length).toBeGreaterThan(0);
      expect(pages(first).length).toBeGreaterThan(0);
      expect(second.map(([name]) => name)).toEqual(first.map(([name]) => name));
      expect(pages(second)).toEqual(pages(first));
    });

    it('resumes a session interrupted while processing, with a new service, and publishes it', async () => {
      const { env, sessionId } = await uploadFixture('resume-after-restart');
      const session = await env.sessionRepository.findById(sessionId);
      await env.sessionRepository.save({
        ...session!,
        finalization: {
          jobId: 'job-before-restart',
          state: 'processing',
          updatedAt: new Date().toISOString(),
        },
      });

      // A new process: a new job service that knows nothing of the previous one.
      const restarted = env.createJobService();
      expect(await restarted.resumeInterruptedFinalizations()).toBe(1);
      await waitForJob(restarted, 'job-before-restart');
      await waitForRelease(env.contentRoot, sessionId);

      const manifest = await env.manifestFileSystem.load();
      expect(manifest?.pages.length).toBeGreaterThan(0);
      const recorded = await env.sessionRepository.findById(sessionId);
      expect(recorded?.finalization).toMatchObject({
        jobId: 'job-before-restart',
        state: 'completed',
      });
    });

    it('removes the raw notes and the staging once the session is completed', async () => {
      const { env, sessionId } = await uploadFixture('cleans-after-completed');
      const jobId = await env.finalizationJobService.queueFinalization(sessionId);

      await waitForJob(env.finalizationJobService, jobId);
      await waitForRelease(env.contentRoot, sessionId);

      expect(await exists(sessionNotesRoot(env.contentRoot, sessionId))).toBe(false);
      expect(await exists(path.join(env.contentRoot, '.staging', sessionId))).toBe(false);
    });
  });
});
