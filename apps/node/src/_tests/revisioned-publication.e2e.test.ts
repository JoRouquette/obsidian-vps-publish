/**
 * Publication in revisions: the served site only changes when the pointer moves, whatever step a
 * stop interrupts, and a kept revision can be served again.
 */

import { randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { CreateSessionHandler, FinishSessionHandler, UploadNotesHandler } from '@core-application';
import { type LoggerPort, LogLevel, type PublishableNote } from '@core-domain';
import express from 'express';
import request from 'supertest';

import { FileSystemSessionRepository } from '../infra/filesystem/file-system-session.repository';
import { ManifestFileSystem } from '../infra/filesystem/manifest-file-system';
import { NotesFileSystemStorage } from '../infra/filesystem/notes-file-system.storage';
import { RevisionStore } from '../infra/filesystem/revision-store';
import { SessionNotesFileStorage } from '../infra/filesystem/session-notes-file.storage';
import { StagingManager } from '../infra/filesystem/staging-manager';
import { createAdminRevisionsController } from '../infra/http/express/controllers/admin-revisions.controller';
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

describe('Publication in revisions', () => {
  let tmpDir: string;
  let contentRoot: string;
  let assetsRoot: string;

  const boot = (keep = 3) => {
    const revisions = new RevisionStore(
      { contentRoot: () => contentRoot, assetsRoot: () => assetsRoot },
      { enabled: true, keep }
    );
    revisions.initialize(randomUUID);
    const stagingManager = new StagingManager(
      contentRoot,
      assetsRoot,
      silentLogger,
      undefined,
      revisions
    );
    const sessionRepository = new FileSystemSessionRepository(path.join(tmpDir, 'sessions'));
    const notesStorage = new SessionNotesFileStorage(contentRoot, silentLogger);
    const renderer = new MarkdownItRenderer(new CalloutRendererService(), silentLogger);
    const stagingNotes = (sid: string): NotesFileSystemStorage =>
      new NotesFileSystemStorage(stagingManager.contentStagingPath(sid), silentLogger);
    const stagingManifest = (sid: string): ManifestFileSystem =>
      new ManifestFileSystem(stagingManager.contentStagingPath(sid), silentLogger);
    const createSession = new CreateSessionHandler(
      new UuidIdGenerator(),
      sessionRepository,
      new ManifestFileSystem(() => revisions.contentRoot(), silentLogger),
      silentLogger
    );
    const uploadNotes = new UploadNotesHandler(
      renderer,
      stagingNotes,
      stagingManifest,
      silentLogger,
      notesStorage,
      undefined,
      undefined
    );
    // As in app.ts: without an id generator a refused publication cannot be confirmed.
    const finishSession = new FinishSessionHandler(sessionRepository, undefined, {
      generateId: randomUUID,
    });
    const finalizer = new SessionFinalizerService(
      notesStorage,
      stagingManager,
      renderer,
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
      { revisions, maxDeleteRatio: 0.5 }
    );

    const start = async (
      text: string,
      finish: { vaultPaths?: string[]; allowMassDelete?: boolean } = {}
    ) => {
      const notes = [note(text.replace(/\W+/g, '-'), 'Alpha', text)];
      const started = await createSession.handle({
        notesPlanned: 1,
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
        notesProcessed: 1,
        assetsProcessed: 0,
        vaultPaths: ['Vault/Blog/Alpha.md'],
        ...finish,
      });
      return jobs.queueFinalization(started.sessionId);
    };
    const publish = async (text: string) => {
      const job = await jobs.waitForJob(await start(text), 60_000);
      expect(job?.error).toBeUndefined();
      expect(job?.status).toBe('completed');
    };
    return { revisions, jobs, start, publish, finishSession };
  };

  const served = async (revisions: RevisionStore): Promise<string> => {
    const read = async (dir: string): Promise<string> => {
      const parts: string[] = [];
      for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.name.startsWith('.')) continue;
        if (entry.isDirectory()) parts.push(await read(full));
        else if (entry.name.endsWith('.html')) parts.push(await fs.readFile(full, 'utf8'));
      }
      return parts.join('\n');
    };
    return read(revisions.contentRoot());
  };

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'revisioned-'));
    contentRoot = path.join(tmpDir, 'content');
    assetsRoot = path.join(tmpDir, 'assets');
    for (const dir of [contentRoot, assetsRoot, path.join(tmpDir, 'sessions')]) {
      await fs.mkdir(dir, { recursive: true });
    }
  });

  afterEach(async () => {
    jest.restoreAllMocks();
    await fs.rm(tmpDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  });

  it('publishes each session in a new revision and serves an older one after a rollback', async () => {
    const { revisions, publish } = boot();
    await publish('First text');
    const first = revisions.currentRevision()!;
    await publish('Second text');

    expect(await served(revisions)).toContain('Second text');
    expect(revisions.previousRevision()).toBe(first);
    expect(await fs.readdir(contentRoot)).not.toContain('_manifest.json');

    revisions.rollback(first);

    expect(await served(revisions)).toContain('First text');
    expect(await served(revisions)).not.toContain('Second text');
    expect(boot().revisions.currentRevision()).toBe(first);
  }, 120_000);

  const snapshot = async (dir: string): Promise<Record<string, string>> => {
    const files: Record<string, string> = {};
    for (const entry of await fs.readdir(dir, { withFileTypes: true, recursive: true })) {
      if (!entry.isFile()) continue;
      const full = path.join(entry.parentPath, entry.name);
      files[path.relative(dir, full)] = await fs.readFile(full, 'utf8');
    }
    return files;
  };

  it('leaves an older revision untouched and writes the backlinks in the new one', async () => {
    const { revisions, publish } = boot();
    await publish('First text');
    const first = revisions.revisionRoots(revisions.currentRevision()!);
    await fs.writeFile(path.join(first.assetsRoot, 'image.png'), 'png');
    const before = await snapshot(first.contentRoot);

    await publish('Second text');

    expect(await snapshot(first.contentRoot)).toEqual(before);
    expect(await snapshot(first.assetsRoot)).toEqual({ 'image.png': 'png' });
    expect(await fs.readdir(revisions.contentRoot())).toContain('_backlinks.json');
  }, 120_000);

  it('asks for a confirmation before emptying the site, then publishes the same session', async () => {
    const { publish, start, jobs, revisions, finishSession } = boot();
    await publish('Kept text');
    const current = revisions.currentRevision();
    const jobId = await start('Ignored', { vaultPaths: [] });

    await expect(jobs.waitForJob(jobId, 60_000)).rejects.toThrow(
      'the list of vault notes is empty'
    );
    expect(revisions.currentRevision()).toBe(current);

    const { sessionId } = jobs.getJobStatus(jobId)!;
    const confirmed = await finishSession.handle({
      sessionId,
      notesProcessed: 1,
      assetsProcessed: 0,
      vaultPaths: [],
      allowMassDelete: true,
    });
    const retried = await jobs.queueFinalization(sessionId, confirmed.finalizationJobId);

    expect((await jobs.waitForJob(retried, 60_000))?.status).toBe('completed');
    expect(revisions.currentRevision()).not.toBe(current);
  }, 120_000);

  it('does not publish again what a rollback cancelled', async () => {
    const before = boot();
    await before.publish('Old text');
    let reached!: () => void;
    const stopped = new Promise<void>((resolve) => (reached = resolve));
    jest
      .spyOn(before.revisions as unknown as { switchPointer: () => void }, 'switchPointer')
      .mockImplementation(() => (reached(), new Promise(() => undefined)));
    jest.spyOn(before.revisions, 'publish').mockImplementation(async () => {
      reached();
      return new Promise<never>(() => undefined);
    });
    const jobId = await before.start('New text');
    await stopped;
    jest.restoreAllMocks();

    const after = boot();
    after.revisions.rollback(after.revisions.currentRevision()!);
    expect(await after.jobs.resumeInterruptedFinalizations()).toBe(1);
    await expect(after.jobs.waitForJob(jobId, 60_000)).rejects.toThrow();

    expect(await served(after.revisions)).toContain('Old text');
    expect(after.revisions.list()).toHaveLength(1);
  }, 120_000);

  it('lists, shows and serves again a revision through the admin routes', async () => {
    const { revisions, publish } = boot();
    await publish('First text');
    const first = revisions.currentRevision()!;
    await publish('Second text');
    const afterRollback = jest.fn(async () => undefined);
    let publishing = false;
    const app = express().use(
      createAdminRevisionsController(revisions, afterRollback, () => publishing)
    );

    const list = await request(app).get('/revisions').expect(200);
    expect(list.body.revisions).toHaveLength(2);
    const view = await request(app).get(`/revisions/${first}/content/_manifest.json`).expect(200);
    expect(view.headers['content-security-policy']).toContain('sandbox');
    expect(view.headers['x-content-type-options']).toBe('nosniff');
    await request(app).get(`/revisions/${randomUUID()}/content/_manifest.json`).expect(404);

    const release = await revisions.acquire();
    await request(app).post(`/revisions/${first}/rollback`).expect(409);
    release();
    publishing = true;
    await request(app).post(`/revisions/${first}/rollback`).expect(409);
    publishing = false;
    await request(app).post(`/revisions/${randomUUID()}/rollback`).expect(404);
    await request(app).post(`/revisions/${first}/rollback`).expect(200);

    expect(revisions.currentRevision()).toBe(first);
    expect(afterRollback).toHaveBeenCalledTimes(1);
  }, 120_000);

  it('keeps no more revisions than asked', async () => {
    const { revisions, publish } = boot(2);
    await publish('One');
    await publish('Two');
    await publish('Three');

    expect(revisions.list()).toHaveLength(2);
    expect(await fs.readdir(path.join(assetsRoot, '.revisions'))).toHaveLength(2);
  }, 120_000);

  it('keeps serving the old publication when the publication fails', async () => {
    const { revisions, publish, start, jobs } = boot();
    await publish('Stable text');
    const current = revisions.currentRevision();
    jest.spyOn(revisions, 'publish').mockRejectedValue(new Error('disk full'));

    await expect(jobs.waitForJob(await start('Broken text'), 60_000)).rejects.toThrow('disk full');

    expect(revisions.currentRevision()).toBe(current);
    expect(await served(revisions)).toContain('Stable text');
    expect(revisions.list()).toHaveLength(1);
  }, 120_000);

  const hang = () => new Promise<never>(() => undefined);
  const crash = () => {
    throw new Error('stopped');
  };

  // Each entry stops the process between two steps of a publication.
  const stops: [
    string,
    boolean,
    (revisions: RevisionStore, reached: () => void, jobs: SessionFinalizationJobService) => void,
  ][] = [
    [
      'before the revision is built',
      false,
      (revisions, reached) =>
        jest.spyOn(revisions, 'prepare').mockImplementation(() => (reached(), hang())),
    ],
    [
      'with the revision built but not sealed',
      false,
      (revisions, reached) =>
        jest.spyOn(revisions, 'publish').mockImplementation(() => (reached(), hang())),
    ],
    [
      'with the revision sealed but not served',
      false,
      (revisions, reached) =>
        jest
          .spyOn(revisions as unknown as { switchPointer: () => void }, 'switchPointer')
          .mockImplementation(() => (reached(), crash())),
    ],
    [
      'with the revision served but not recorded',
      true,
      (revisions, reached, jobs) => {
        const write = revisions.writeIntent.bind(revisions);
        jest.spyOn(revisions, 'writeIntent').mockImplementation((sessionId, intent) => {
          if (intent.status !== 'switched') write(sessionId, intent);
        });
        jest
          .spyOn(
            jobs as unknown as { triggerCompletionCallbacks: () => Promise<void> },
            'triggerCompletionCallbacks'
          )
          .mockImplementation(() => (reached(), hang()));
      },
    ],
  ];

  it.each(stops)(
    'resumes a publication stopped %s',
    async (_label, alreadyServed, install) => {
      const before = boot();
      await before.publish('Old text');
      let reached!: () => void;
      const stopped = new Promise<void>((resolve) => (reached = resolve));
      install(before.revisions, reached, before.jobs);
      // A thrown stop must not run the failure handling a dead process would not run.
      jest.spyOn(before.revisions, 'discard').mockImplementation(async () => undefined);
      jest
        .spyOn(
          before.jobs as unknown as { persistFinalization: () => Promise<boolean> },
          'persistFinalization'
        )
        .mockImplementation(async function (this: unknown, ...args: unknown[]) {
          if (args[2] === 'failed') return false;
          return (
            SessionFinalizationJobService.prototype as unknown as {
              persistFinalization: (...a: unknown[]) => Promise<boolean>;
            }
          ).persistFinalization.apply(before.jobs, args);
        });
      const jobId = await before.start('New text');
      await stopped;
      await new Promise((resolve) => setTimeout(resolve, 50));
      jest.restoreAllMocks();

      const after = boot();
      if (!alreadyServed) expect(await served(after.revisions)).toContain('Old text');
      expect(await after.jobs.resumeInterruptedFinalizations()).toBe(1);
      await after.jobs.waitForJob(jobId, 60_000);
      expect(await served(after.revisions)).toContain('New text');
      expect(after.revisions.list().filter((r) => r.current)).toHaveLength(1);
      expect(after.revisions.list()).toHaveLength(2);
    },
    120_000
  );

  it('republishes without any note into a new revision', async () => {
    const { revisions, jobs, publish, finishSession } = boot();
    await publish('First text.');
    const previous = revisions.contentRoot();
    const sessionRepository = new FileSystemSessionRepository(path.join(tmpDir, 'sessions'));
    const session = await new CreateSessionHandler(
      new UuidIdGenerator(),
      sessionRepository,
      new ManifestFileSystem(() => revisions.contentRoot(), silentLogger),
      silentLogger
    ).handle({
      notesPlanned: 0,
      assetsPlanned: 0,
      batchConfig: { maxBytesPerRequest: 1_000_000 },
      ignoreRules: [],
      ignoredTags: [],
      pipelineSignature: { version: 'repro', renderSettingsHash: 'repro' },
      deduplicationEnabled: true,
    });
    await finishSession.handle({
      sessionId: session.sessionId,
      notesProcessed: 0,
      assetsProcessed: 0,
      vaultPaths: ['Vault/Blog/Alpha.md'],
    });

    const job = await jobs.waitForJob(await jobs.queueFinalization(session.sessionId), 60_000);

    expect(job?.error).toBeUndefined();
    expect(revisions.contentRoot()).not.toBe(previous);
    await expect(served(revisions)).resolves.toContain('First text.');
  });

  it('writes the finalization history outside the revisions', async () => {
    await boot().publish('First text.');
    // A second start: the served content is now inside a revision.
    await boot().publish('Second text.');
    await fs.rm(path.join(contentRoot, '.admin'), { recursive: true, force: true });

    await boot().publish('Third text.');

    await expect(
      fs.readFile(path.join(contentRoot, '.admin', 'finalization-history.jsonl'), 'utf8')
    ).resolves.toContain('completed');
  });
});
