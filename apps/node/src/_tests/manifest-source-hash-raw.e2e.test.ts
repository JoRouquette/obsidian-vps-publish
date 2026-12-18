import { createHash } from 'node:crypto';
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
import {
  deterministicTransformParityFixtures,
  deterministicTransformParityIgnoreRules,
} from '@core-application/_tests/fixtures/deterministic-transform-parity.fixture';
import { DetectAssetsService } from '@core-application/vault-parsing/services/detect-assets.service';
import { DetectLeafletBlocksService } from '@core-application/vault-parsing/services/detect-leaflet-blocks.service';
import { NormalizeFrontmatterService } from '@core-application/vault-parsing/services/normalize-frontmatter.service';
import { RemoveNoPublishingMarkerService } from '@core-application/vault-parsing/services/remove-no-publishing-marker.service';
import { RenderInlineDataviewService } from '@core-application/vault-parsing/services/render-inline-dataview.service';
import { buildNoteSourceFingerprintInput } from '@core-domain/utils/note-source-fingerprint.util';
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

const sha256 = (value: string): string => createHash('sha256').update(value, 'utf8').digest('hex');

/** What the plugin hashes for a note it uploads. */
const pluginHash = (note: {
  content: string;
  frontmatter: any;
  relativePath: string;
  folderConfig: any;
}): string => sha256(buildNoteSourceFingerprintInput(note.content, note.frontmatter, note));

/**
 * Mirrors the plugin filter: a note is skipped when its fingerprint hash equals the one
 * recorded by the server for the same vault path (the plugin lives in another Nx project,
 * so its code cannot be imported here; its own tests cover the filter itself).
 */
const simulatePluginFilter = (
  notes: Array<{
    vaultPath: string;
    content: string;
    frontmatter: any;
    relativePath: string;
    folderConfig: any;
  }>,
  existing: Readonly<Record<string, string>> | undefined
) => {
  const notesToUpload = notes.filter((note) => existing?.[note.vaultPath] !== pluginHash(note));
  return { notesToUpload, skippedCount: notes.length - notesToUpload.length };
};

const pipelineSignature = { version: '1.0.0', renderSettingsHash: 'settings-hash' } as any;

describe('Manifest source hash of the uploaded content', () => {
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
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'manifest-source-hash-'));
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

  /** Notes whose server-side transformations (frontmatter strip, markdown links) change the text. */
  async function buildTransformedNotes() {
    const collected = deterministicTransformParityFixtures[0].notes.map((note, index) => ({
      ...note,
      // Values that the JSON trip and the schema could alter: a date, a decimal, nested keys out of
      // order, an accented key, tags.
      frontmatter: {
        ...(note.frontmatter as unknown as Record<string, unknown>),
        écrit: new Date('2026-01-02T03:04:05.000Z'),
        estimation: 1.5,
        meta: { z: 1, a: [{ y: 1, x: 2 }] },
        tags: ['alpha', 'beta'],
      } as unknown as typeof note.frontmatter,
      content:
        (index % 2 === 0 ? '---\r\nflag: true\r\n---\r\n' : '') +
        `${note.content}\r\n\r\nVoir [le canon](Canon.md) et [ailleurs](Autre note.md)\r\n`,
    }));
    return buildParseHandler().handle(collected);
  }

  async function publish(env: Awaited<ReturnType<typeof createEnvironment>>, notes: any[]) {
    const created = await env.createSessionHandler.handle({
      notesPlanned: notes.length,
      assetsPlanned: 0,
      batchConfig: { maxBytesPerRequest: 1024 * 1024 },
      ignoreRules: deterministicTransformParityIgnoreRules,
      pipelineSignature,
    });
    const uploaded = buildUploadSessionNotes(notes);
    // The server receives the notes as the HTTP layer parses them, after a JSON round trip.
    const received = uploaded.map((note) =>
      UploadSessionNoteDto.parse(JSON.parse(JSON.stringify(note)))
    );
    await env.uploadNotesHandler.handle({ sessionId: created.sessionId, notes: received as any });
    await env.finishSessionHandler.handle({
      sessionId: created.sessionId,
      notesProcessed: notes.length,
      assetsProcessed: 0,
    });
    const jobId = await env.finalizationJobService.queueFinalization(created.sessionId);
    await waitForJob(env.finalizationJobService, jobId);
    await waitForRelease(env.contentRoot, created.sessionId);
    return uploaded;
  }

  it('stores the hash of the uploaded text and frontmatter, not of the transformed text', async () => {
    const env = await createEnvironment();
    const notes = await buildTransformedNotes();

    const uploaded = await publish(env, notes);

    const manifest = await env.manifestFileSystem.load();
    expect(manifest?.pages.length).toBeGreaterThan(0);
    for (const page of manifest?.pages ?? []) {
      const source = uploaded.find((note) => note.vaultPath === page.vaultPath);
      expect(source).toBeDefined();
      expect(page.sourceHash).toBe(pluginHash(source!));
      expect(page.sourceSize).toBe(Buffer.byteLength(source!.content, 'utf8'));
    }
  });

  it('gives the next session the hashes that the plugin computes on the same notes', async () => {
    const env = await createEnvironment();
    const notes = await buildTransformedNotes();

    const uploaded = await publish(env, notes);

    const next = await env.createSessionHandler.handle({
      notesPlanned: notes.length,
      assetsPlanned: 0,
      batchConfig: { maxBytesPerRequest: 1024 * 1024 },
      ignoreRules: deterministicTransformParityIgnoreRules,
      pipelineSignature,
    });

    const known = next.existingSourceNoteHashesByVaultPath ?? {};
    expect(Object.keys(known).length).toBeGreaterThan(0);
    for (const [vaultPath, hash] of Object.entries(known)) {
      const source = uploaded.find((note) => note.vaultPath === vaultPath);
      expect(hash).toBe(pluginHash(source!));
    }
  });

  it('skips the notes of the next publication and sends back the one whose frontmatter changed', async () => {
    const env = await createEnvironment();
    const notes = await buildTransformedNotes();
    expect(notes.length).toBeGreaterThan(1);
    await publish(env, notes);

    const next = await env.createSessionHandler.handle({
      notesPlanned: notes.length,
      assetsPlanned: 0,
      batchConfig: { maxBytesPerRequest: 1024 * 1024 },
      ignoreRules: deterministicTransformParityIgnoreRules,
      pipelineSignature,
    });
    const run = async (candidates: any[]) =>
      simulatePluginFilter(candidates, next.existingSourceNoteHashesByVaultPath);

    const untouched = await run(notes);
    expect(untouched.skippedCount).toBe(notes.length);
    expect(untouched.notesToUpload).toEqual([]);

    const editedFrontmatter = notes.map((note, index) =>
      index === 0
        ? {
            ...note,
            frontmatter: {
              ...note.frontmatter,
              flat: { ...note.frontmatter.flat, statut: 'publié' },
            },
          }
        : note
    );
    expect((await run(editedFrontmatter)).notesToUpload.map((note) => note.vaultPath)).toEqual([
      notes[0].vaultPath,
    ]);

    const editedTags = notes.map((note, index) =>
      index === 1
        ? {
            ...note,
            frontmatter: { ...note.frontmatter, tags: [...note.frontmatter.tags, 'nouveau'] },
          }
        : note
    );
    expect((await run(editedTags)).notesToUpload.map((note) => note.vaultPath)).toEqual([
      notes[1].vaultPath,
    ]);

    const editedContent = notes.map((note, index) =>
      index === 0 ? { ...note, content: `${note.content}\najout` } : note
    );
    expect((await run(editedContent)).notesToUpload.map((note) => note.vaultPath)).toEqual([
      notes[0].vaultPath,
    ]);
  });

  it('sends back the notes of a folder whose route base changed, and publishes them at the new route', async () => {
    const env = await createEnvironment();
    const notes = await buildTransformedNotes();
    await publish(env, notes);

    const next = await env.createSessionHandler.handle({
      notesPlanned: notes.length,
      assetsPlanned: 0,
      batchConfig: { maxBytesPerRequest: 1024 * 1024 },
      ignoreRules: deterministicTransformParityIgnoreRules,
      pipelineSignature,
    });
    const moved = notes.map((note, index) =>
      index === 0
        ? { ...note, folderConfig: { ...note.folderConfig, routeBase: '/nouvelle-base' } }
        : note
    );
    const { notesToUpload } = simulatePluginFilter(moved, next.existingSourceNoteHashesByVaultPath);
    expect(notesToUpload.map((note) => note.vaultPath)).toEqual([notes[0].vaultPath]);

    await publish(env, moved);

    const manifest = await env.manifestFileSystem.load();
    const page = manifest?.pages.find((entry) => entry.vaultPath === notes[0].vaultPath);
    expect(page?.route.startsWith('/nouvelle-base')).toBe(true);
    const sibling = manifest?.pages.find((entry) => entry.vaultPath === notes[1].vaultPath);
    expect(sibling?.route.startsWith('/nouvelle-base')).toBe(false);
  });

  it('sends back a note whose folder now ignores a cleanup rule', async () => {
    const env = await createEnvironment();
    const notes = await buildTransformedNotes();
    await publish(env, notes);

    const next = await env.createSessionHandler.handle({
      notesPlanned: notes.length,
      assetsPlanned: 0,
      batchConfig: { maxBytesPerRequest: 1024 * 1024 },
      ignoreRules: deterministicTransformParityIgnoreRules,
      pipelineSignature,
    });
    const changed = notes.map((note) => ({
      ...note,
      folderConfig: { ...note.folderConfig, ignoredCleanupRuleIds: ['some-rule'] },
    }));

    expect(
      simulatePluginFilter(changed, next.existingSourceNoteHashesByVaultPath).notesToUpload
    ).toHaveLength(notes.length);
  });
});
