import { constants, existsSync, promises as fs } from 'node:fs';
import { closeSync, fsyncSync, mkdirSync, openSync, readdirSync, readFileSync } from 'node:fs';
import { renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import type { LoggerPort } from '@core-domain';
import { Mutex } from 'async-mutex';

import { LEGACY_SESSION_FILE } from './legacy-session-cleanup';
import { type PublishedRoots, REVISIONS_DIR } from './published-roots';

const POINTER_FILE = 'current.json';
const JOURNAL_FILE = 'migration.json';
const BUILDING_SUFFIX = '.building';
const META_SUFFIX = '.meta.json';
const INTENT_PREFIX = 'intent-';
const REVISION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const SESSION_ID = /^[A-Za-z0-9_-]{1,128}$/;
// The temporary file of an atomic write: it can vanish while a tree is being linked.
const ATOMIC_TEMPORARY = /\.[0-9a-f-]{36}\.tmp$/;
// What `link` answers on a file system without (or out of) hard links: a copy does the job there.
const NO_HARD_LINK = new Set(['EPERM', 'EXDEV', 'ENOTSUP', 'EOPNOTSUPP', 'ENOSYS', 'EMLINK']);
// Files handled at once while a revision is built.
const FILE_BATCH = 32;

/** `active`: a revision is served. `disabled`: back on the base roots. `empty`: purged. */
export type PointerState = 'active' | 'disabled' | 'empty';

export interface RevisionPointer {
  schemaVersion: 1;
  state: PointerState;
  revision: string | null;
  previousRevision: string | null;
  switchedAt: string;
}

export interface RevisionInfo {
  revision: string;
  createdAt: string;
  current: boolean;
  previous: boolean;
}

/** `switched`: the pointer moved. `cancelled`: a rollback happened, do not publish it again. */
export interface RevisionIntent {
  targetRevision: string;
  status: 'pending' | 'switched' | 'cancelled';
}

/** Marker of a complete revision. `files` counts what each root held when it was sealed. */
interface RevisionMeta {
  revision: string;
  createdAt: string;
  files?: { contentRoot: number; assetsRoot: number };
}

export interface RevisionRoots {
  contentRoot: string;
  assetsRoot: string;
}

interface MigrationJournal {
  direction: 'enable' | 'disable';
  revision: string;
}

export interface RevisionStoreOptions {
  enabled: boolean;
  keep: number;
  logger?: Pick<LoggerPort, 'info' | 'warn' | 'error'>;
  /** Folders a migration must never move into a revision, such as the sessions. */
  privateRoots?: string[];
}

export class RevisionUnavailableError extends Error {
  constructor(revision: string) {
    super(`Revision ${revision} is not available`);
    this.name = 'RevisionUnavailableError';
  }
}

/**
 * Keeps the published site in immutable revisions, `.revisions/<id>` in each published root, and
 * one pointer file telling which one is served. Switching is a single rename of that file.
 * See docs/revisions.md.
 */
export class RevisionStore implements PublishedRoots {
  private readonly mutex = new Mutex();
  private pointer: RevisionPointer | null = null;
  private copyFallbackReported = false;

  constructor(
    private readonly base: PublishedRoots,
    private readonly options: RevisionStoreOptions
  ) {}

  get enabled(): boolean {
    return this.options.enabled;
  }

  /** Revision served now, or null when the site is served from the base roots. */
  currentRevision(): string | null {
    return this.pointer?.state === 'active' ? this.pointer.revision : null;
  }

  previousRevision(): string | null {
    return this.pointer?.state === 'active' ? this.pointer.previousRevision : null;
  }

  switchedAt(): string | null {
    return this.pointer?.switchedAt ?? null;
  }

  contentRoot(): string {
    const revision = this.currentRevision();
    return revision ? this.rootsOf(revision).contentRoot : this.base.contentRoot();
  }

  assetsRoot(): string {
    const revision = this.currentRevision();
    return revision ? this.rootsOf(revision).assetsRoot : this.base.assetsRoot();
  }

  /** A publication, a rollback or a purge holds the lock. */
  isBusy(): boolean {
    return this.mutex.isLocked();
  }

  /** Holds the publication lock until the returned release is called. */
  acquire(): Promise<() => void> {
    return this.mutex.acquire();
  }

  /** One publication, rollback or purge at a time. */
  runExclusive<T>(work: () => Promise<T>): Promise<T> {
    return this.mutex.runExclusive(work);
  }

  /**
   * Run before serving, so synchronously: finishes an interrupted migration, then moves the
   * publication into a first revision (enabled) or back to the base roots (disabled).
   * Throws when the revisions cannot be trusted: serving or publishing would lose data.
   */
  initialize(newRevisionId: () => string): void {
    if (this.options.enabled) this.assertSeparateRoots();
    const journal = this.readJson<MigrationJournal>(this.journalPath());
    this.pointer = this.readPointer(journal !== null);
    if (journal) this.migrate(journal);
    else this.assertBaseUntouched();
    this.removeLeftovers();
    this.settleSwitchedIntents();
    this.removeUnserved(this.unservedTargets());

    if (this.options.enabled) {
      if (
        !this.currentRevision() &&
        this.publishedEntries(this.base.contentRoot(), 'contentRoot').length > 0
      ) {
        this.assertNoInterruptedPromotion();
        this.migrate({ direction: 'enable', revision: newRevisionId() });
      }
      // A store always has a pointer: a stop inside the first publication must not read as damage.
      if (!this.pointer) this.switchPointer('disabled', null, null);
      return;
    }
    const current = this.currentRevision();
    if (current) this.migrate({ direction: 'disable', revision: current });
  }

  /** A new building revision holding the current one, unchanged files hard linked. */
  async prepare(revision: string): Promise<RevisionRoots> {
    this.assertRevisionId(revision);
    await this.discard(revision);
    const building = this.rootsOf(revision, BUILDING_SUFFIX);
    const current = this.currentRevision();
    const from = current ? this.rootsOf(current) : null;
    for (const key of ['contentRoot', 'assetsRoot'] as const) {
      await fs.mkdir(building[key], { recursive: true });
      if (from) await this.linkTree(from[key], building[key]);
    }
    return building;
  }

  /** Removes a revision that is not served. */
  async discard(revision: string): Promise<void> {
    this.assertRevisionId(revision);
    if (revision === this.currentRevision()) return;
    await fs.rm(this.metaPath(revision), { force: true });
    for (const suffix of ['', BUILDING_SUFFIX]) {
      const roots = this.rootsOf(revision, suffix);
      await fs.rm(roots.contentRoot, { recursive: true, force: true });
      await fs.rm(roots.assetsRoot, { recursive: true, force: true });
    }
  }

  /** Seals the building revision, switches the pointer to it, then drops the oldest ones. */
  async publish(revision: string): Promise<void> {
    this.assertRevisionId(revision);
    const building = this.rootsOf(revision, BUILDING_SUFFIX);
    const sealed = this.rootsOf(revision);
    for (const key of ['contentRoot', 'assetsRoot'] as const) {
      await this.syncNewFiles(building[key]);
      await fs.rename(building[key], sealed[key]);
      this.syncFolder(path.dirname(sealed[key]));
    }
    this.writeMeta(revision);
    this.switchPointer('active', revision, this.currentRevision());
    // The publication is served from here on: nothing below may report it as failed.
    await this.prune().catch((error: unknown) => {
      this.options.logger?.warn('Could not remove old revisions', { error });
    });
  }

  /** Complete revisions, newest first. */
  list(): RevisionInfo[] {
    const folder = this.revisionsDir(this.base.contentRoot());
    if (!existsSync(folder)) return [];
    return readdirSync(folder)
      .filter((name) => name.endsWith(META_SUFFIX))
      .map((name) => name.slice(0, -META_SUFFIX.length))
      .filter((revision) => this.isComplete(revision))
      .map((revision) => ({
        revision,
        createdAt: this.readJson<{ createdAt?: string }>(this.metaPath(revision))?.createdAt ?? '',
        current: revision === this.currentRevision(),
        previous: revision === this.previousRevision(),
      }))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  /** Roots of a complete revision, for reading it without serving it. */
  revisionRoots(revision: string): RevisionRoots {
    if (!this.isComplete(revision)) throw new RevisionUnavailableError(revision);
    return this.rootsOf(revision);
  }

  /** Serves a kept revision again. Call it inside `runExclusive`. */
  rollback(revision: string): void {
    if (!this.options.enabled || !this.isComplete(revision)) {
      throw new RevisionUnavailableError(revision);
    }
    const unserved = this.unservedTargets();
    if (unserved.has(revision) || !this.hasSealedFiles(revision)) {
      throw new RevisionUnavailableError(revision);
    }
    this.cancelPendingIntents();
    this.removeUnserved(unserved);
    if (revision !== this.currentRevision()) {
      this.switchPointer('active', revision, this.currentRevision());
    }
  }

  /** Drops every revision. Call it inside `runExclusive`. */
  async purge(): Promise<void> {
    if (!existsSync(this.revisionsDir(this.base.contentRoot()))) return;
    // Written first: an interrupted purge must not be read as a damaged store.
    this.switchPointer('empty', null, null);
    this.removeRevisions();
  }

  readIntent(sessionId: string): RevisionIntent | null {
    return this.readJson<RevisionIntent>(this.intentPath(sessionId));
  }

  writeIntent(sessionId: string, intent: RevisionIntent): void {
    mkdirSync(this.revisionsDir(this.base.contentRoot()), { recursive: true });
    this.writeDurable(this.intentPath(sessionId), JSON.stringify(intent));
  }

  removeIntent(sessionId: string): void {
    rmSync(this.intentPath(sessionId), { force: true });
  }

  /** A stop between the switch and its record must not publish that session again. */
  private settleSwitchedIntents(): void {
    const current = this.currentRevision();
    for (const [sessionId, intent] of this.intents()) {
      if (intent.status === 'pending' && intent.targetRevision === current) {
        this.writeIntent(sessionId, { ...intent, status: 'switched' });
      }
    }
  }

  /**
   * Revisions a publication sealed without ever serving them (a stop, or a rollback, came before
   * the switch): restoring one would put online content that never was.
   */
  private unservedTargets(): Set<string> {
    const served = new Set([this.currentRevision(), this.previousRevision()]);
    return new Set(
      this.intents()
        .filter(([, intent]) => intent.status !== 'switched')
        .map(([, intent]) => intent.targetRevision)
        .filter((revision) => REVISION_ID.test(revision) && !served.has(revision))
    );
  }

  private removeUnserved(revisions: Set<string>): void {
    for (const revision of revisions) {
      rmSync(this.metaPath(revision), { force: true });
      const roots = this.rootsOf(revision);
      rmSync(roots.contentRoot, { recursive: true, force: true });
      rmSync(roots.assetsRoot, { recursive: true, force: true });
    }
  }

  private writeMeta(revision: string): void {
    const roots = this.rootsOf(revision);
    const meta: RevisionMeta = {
      revision,
      createdAt: new Date().toISOString(),
      files: {
        contentRoot: this.countFiles(roots.contentRoot),
        assetsRoot: this.countFiles(roots.assetsRoot),
      },
    };
    this.writeDurable(this.metaPath(revision), JSON.stringify(meta));
  }

  /** A revision that lost files since it was sealed must not be served again. */
  private hasSealedFiles(revision: string): boolean {
    const files = this.readJson<RevisionMeta>(this.metaPath(revision))?.files;
    if (!files) return true;
    const roots = this.rootsOf(revision);
    return (['contentRoot', 'assetsRoot'] as const).every(
      (key) => this.countFiles(roots[key]) >= files[key]
    );
  }

  private countFiles(folder: string): number {
    return readdirSync(folder, { withFileTypes: true }).reduce(
      (count, entry) =>
        count +
        (entry.isDirectory()
          ? this.countFiles(path.join(folder, entry.name))
          : entry.isFile() && !ATOMIC_TEMPORARY.test(entry.name)
            ? 1
            : 0),
      0
    );
  }

  private cancelPendingIntents(): void {
    for (const [sessionId, intent] of this.intents()) {
      if (intent.status === 'pending') {
        this.writeIntent(sessionId, { ...intent, status: 'cancelled' });
      }
    }
  }

  private intents(): [string, RevisionIntent][] {
    const folder = this.revisionsDir(this.base.contentRoot());
    if (!existsSync(folder)) return [];
    return readdirSync(folder)
      .filter((name) => name.startsWith(INTENT_PREFIX) && name.endsWith('.json'))
      .map((name) => name.slice(INTENT_PREFIX.length, -'.json'.length))
      .flatMap((sessionId) => {
        const intent = this.readIntent(sessionId);
        return intent ? [[sessionId, intent] as [string, RevisionIntent]] : [];
      });
  }

  private async prune(): Promise<void> {
    const current = this.currentRevision();
    const kept = new Set([current]);
    const previous = this.previousRevision();
    if (this.options.keep > 1 && previous) kept.add(previous);
    for (const { revision } of this.list()) {
      if (kept.size >= this.options.keep) break;
      kept.add(revision);
    }
    for (const { revision } of this.list()) {
      if (kept.has(revision)) continue;
      try {
        await this.discard(revision);
      } catch (error) {
        // The publication is done: a leftover is removed at the next publication.
        this.options.logger?.warn('Could not remove an old revision', { revision, error });
      }
    }
  }

  private switchPointer(state: PointerState, revision: string | null, previous: string | null) {
    const pointer: RevisionPointer = {
      schemaVersion: 1,
      state,
      revision,
      previousRevision: previous === revision ? null : previous,
      switchedAt: new Date().toISOString(),
    };
    mkdirSync(this.revisionsDir(this.base.contentRoot()), { recursive: true });
    this.writeDurable(this.pointerPath(), JSON.stringify(pointer));
    this.pointer = pointer;
  }

  private readPointer(migrating: boolean): RevisionPointer | null {
    const pointer = this.readJson<RevisionPointer>(this.pointerPath());
    const valid =
      pointer !== null &&
      pointer.schemaVersion === 1 &&
      ['active', 'disabled', 'empty'].includes(pointer.state) &&
      (pointer.state !== 'active' || this.isComplete(pointer.revision ?? ''));
    if (valid) return pointer;
    const folder = this.revisionsDir(this.base.contentRoot());
    const hasRevisions =
      existsSync(folder) && readdirSync(folder).some((name) => name.endsWith(META_SUFFIX));
    if (!migrating && (pointer !== null || hasRevisions)) {
      throw new Error(
        `Unreadable or invalid revision pointer ${this.pointerPath()}: restore it before starting`
      );
    }
    return null;
  }

  /**
   * Moves the publication between the base roots and a revision. The journal is written first and
   * each move is a rename, so running it again finishes it. The pointer is written last.
   */
  private migrate(journal: MigrationJournal): void {
    this.assertRevisionId(journal.revision);
    const revision = this.rootsOf(journal.revision);
    mkdirSync(this.revisionsDir(this.base.contentRoot()), { recursive: true });
    this.writeDurable(this.journalPath(), JSON.stringify(journal));

    for (const key of ['contentRoot', 'assetsRoot'] as const) {
      const root = this.base[key]();
      const [from, to] =
        journal.direction === 'enable' ? [root, revision[key]] : [revision[key], root];
      mkdirSync(to, { recursive: true });
      for (const name of this.publishedEntries(from, key)) {
        rmSync(path.join(to, name), { recursive: true, force: true });
        renameSync(path.join(from, name), path.join(to, name));
      }
    }

    if (journal.direction === 'enable') {
      this.writeMeta(journal.revision);
      this.switchPointer('active', journal.revision, null);
    } else {
      this.switchPointer('disabled', null, null);
      rmSync(this.metaPath(journal.revision), { force: true });
    }
    rmSync(this.journalPath(), { force: true });
    this.options.logger?.info('Publication revisions migrated', { ...journal });
  }

  /**
   * What belongs to the publication: dot entries (staging, notes, revisions), the `lost+found`
   * of a dedicated volume and, in the content root, session files left by older versions (removed
   * at startup) stay in place.
   */
  private publishedEntries(root: string, key: keyof RevisionRoots): string[] {
    if (!existsSync(root)) return [];
    return readdirSync(root).filter(
      (name) =>
        !name.startsWith('.') &&
        name !== 'lost+found' &&
        !(key === 'contentRoot' && LEGACY_SESSION_FILE.test(name))
    );
  }

  /**
   * While a revision is served, the base roots hold no publication. One there was written by a
   * version without revisions: serving the revision would hide it, migrating would delete it.
   */
  private assertBaseUntouched(): void {
    if (!this.currentRevision()) return;
    const found = (['contentRoot', 'assetsRoot'] as const).flatMap((key) =>
      this.publishedEntries(this.base[key](), key).map((name) => path.join(this.base[key](), name))
    );
    if (found.length > 0) {
      throw new Error(
        `Publication files outside the served revision: ${found.slice(0, 5).join(', ')}. ` +
          'Keep the publication you want, then move the other one away (see docs/revisions.md)'
      );
    }
  }

  /** A promotion stopped halfway left the base roots half published: do not seal that. */
  private assertNoInterruptedPromotion(): void {
    if (existsSync(path.join(this.base.contentRoot(), '.promotion-intent.json'))) {
      throw new Error(
        'A publication was interrupted: start with REVISIONS_ENABLED=false, publish again, ' +
          'then enable revisions'
      );
    }
  }

  private removeLeftovers(): void {
    for (const root of [this.base.contentRoot(), this.base.assetsRoot()]) {
      const folder = this.revisionsDir(root);
      if (!existsSync(folder)) continue;
      for (const name of readdirSync(folder)) {
        if (name.endsWith(BUILDING_SUFFIX) || name.endsWith('.tmp') || this.isOrphan(name)) {
          rmSync(path.join(folder, name), { recursive: true, force: true });
        }
      }
    }
    if (this.pointer?.state === 'empty') this.removeRevisions();
  }

  /** A revision folder a stop left without its marker: never served, never restorable. */
  private isOrphan(name: string): boolean {
    return (
      REVISION_ID.test(name) &&
      this.pointer?.state === 'active' &&
      name !== this.pointer.revision &&
      !existsSync(this.metaPath(name))
    );
  }

  private removeRevisions(): void {
    for (const root of [this.base.contentRoot(), this.base.assetsRoot()]) {
      const folder = this.revisionsDir(root);
      if (!existsSync(folder)) continue;
      // Markers first: a revision without its marker is never served nor restored.
      const names = readdirSync(folder).sort(
        (a, b) => Number(b.endsWith(META_SUFFIX)) - Number(a.endsWith(META_SUFFIX))
      );
      for (const name of names) {
        if (name === POINTER_FILE) continue;
        rmSync(path.join(folder, name), { recursive: true, force: true });
      }
    }
  }

  private isComplete(revision: string): boolean {
    if (!REVISION_ID.test(revision) || !existsSync(this.metaPath(revision))) return false;
    const roots = this.rootsOf(revision);
    return existsSync(roots.contentRoot) && existsSync(roots.assetsRoot);
  }

  private async linkTree(from: string, to: string): Promise<void> {
    const entries = await fs.readdir(from, { withFileTypes: true });
    await this.inBatches(
      entries.filter((entry) => entry.isFile() && !ATOMIC_TEMPORARY.test(entry.name)),
      (entry) => this.linkFile(path.join(from, entry.name), path.join(to, entry.name))
    );
    for (const entry of entries.filter((candidate) => candidate.isDirectory())) {
      await fs.mkdir(path.join(to, entry.name), { recursive: true });
      await this.linkTree(path.join(from, entry.name), path.join(to, entry.name));
    }
  }

  private async linkFile(source: string, target: string): Promise<void> {
    try {
      await fs.link(source, target);
    } catch (error) {
      if (!NO_HARD_LINK.has((error as NodeJS.ErrnoException).code ?? '')) throw error;
      if (!this.copyFallbackReported) {
        this.copyFallbackReported = true;
        this.options.logger?.warn('No hard link here: each revision copies the whole site', {
          error,
        });
      }
      await fs.copyFile(source, target, constants.COPYFILE_EXCL);
    }
  }

  /** Flushes the new files, then each folder from the deepest one. */
  private async syncNewFiles(folder: string): Promise<void> {
    const entries = await fs.readdir(folder, { withFileTypes: true });
    await this.inBatches(
      entries.filter((entry) => entry.isFile()),
      async (entry) => {
        const target = path.join(folder, entry.name);
        if ((await fs.stat(target)).nlink !== 1) return;
        const handle = await fs.open(target, 'r+');
        try {
          await handle.sync();
        } finally {
          await handle.close();
        }
      }
    );
    for (const entry of entries.filter((candidate) => candidate.isDirectory())) {
      await this.syncNewFiles(path.join(folder, entry.name));
    }
    this.syncFolder(folder);
  }

  private async inBatches<T>(items: T[], work: (item: T) => Promise<void>): Promise<void> {
    for (let start = 0; start < items.length; start += FILE_BATCH) {
      // All settle before a failure is reported: the caller removes the folder next.
      const results = await Promise.allSettled(items.slice(start, start + FILE_BATCH).map(work));
      const failed = results.find((result) => result.status === 'rejected');
      if (failed) throw (failed as PromiseRejectedResult).reason;
    }
  }

  private syncFolder(folder: string): void {
    try {
      const handle = openSync(folder, 'r');
      try {
        fsyncSync(handle);
      } finally {
        closeSync(handle);
      }
    } catch {
      // Some systems (Windows) cannot sync a folder.
    }
  }

  private writeDurable(filePath: string, data: string): void {
    const temporary = `${filePath}.tmp`;
    writeFileSync(temporary, data, 'utf8');
    const handle = openSync(temporary, 'r+');
    try {
      fsyncSync(handle);
    } finally {
      closeSync(handle);
    }
    renameSync(temporary, filePath);
    this.syncFolder(path.dirname(filePath));
  }

  private readJson<T>(filePath: string): T | null {
    try {
      return JSON.parse(readFileSync(filePath, 'utf8')) as T;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      if (error instanceof SyntaxError) {
        this.options.logger?.error('Unreadable revision file', { filePath });
        return null;
      }
      throw error;
    }
  }

  private assertRevisionId(revision: string): void {
    if (!REVISION_ID.test(revision)) throw new RevisionUnavailableError(revision);
  }

  private assertSeparateRoots(): void {
    const content = path.resolve(this.base.contentRoot()) + path.sep;
    const assets = path.resolve(this.base.assetsRoot()) + path.sep;
    if (content.startsWith(assets) || assets.startsWith(content)) {
      throw new Error('REVISIONS_ENABLED needs CONTENT_ROOT and ASSETS_ROOT not to overlap');
    }
    for (const folder of this.options.privateRoots ?? []) {
      const resolved = path.resolve(folder) + path.sep;
      if (resolved.startsWith(content) || resolved.startsWith(assets)) {
        throw new Error('REVISIONS_ENABLED needs SESSIONS_ROOT outside the published roots');
      }
    }
  }

  private revisionsDir(root: string): string {
    return path.join(root, REVISIONS_DIR);
  }

  private rootsOf(revision: string, suffix = ''): RevisionRoots {
    const name = `${revision}${suffix}`;
    return {
      contentRoot: path.join(this.revisionsDir(this.base.contentRoot()), name),
      assetsRoot: path.join(this.revisionsDir(this.base.assetsRoot()), name),
    };
  }

  private pointerPath(): string {
    return path.join(this.revisionsDir(this.base.contentRoot()), POINTER_FILE);
  }

  private journalPath(): string {
    return path.join(this.revisionsDir(this.base.contentRoot()), JOURNAL_FILE);
  }

  private metaPath(revision: string): string {
    return path.join(this.revisionsDir(this.base.contentRoot()), `${revision}${META_SUFFIX}`);
  }

  private intentPath(sessionId: string): string {
    if (!SESSION_ID.test(sessionId)) throw new Error('Invalid session id');
    return path.join(
      this.revisionsDir(this.base.contentRoot()),
      `${INTENT_PREFIX}${sessionId}.json`
    );
  }
}
