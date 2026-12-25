import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import type { SessionRepository } from '@core-application';
import type { LoggerPort } from '@core-domain';

import type { StagingManager } from '../../filesystem/staging-manager';
import {
  type FinalizationJob,
  type FinalizationJobHistoryEntry,
  SessionFinalizationJobService,
} from '../session-finalization-job.service';
import type { SessionFinalizerService } from '../session-finalizer.service';

type WithHistoryStep = { appendHistory(job: FinalizationJob): Promise<void> };

/**
 * Each write reads the file and may rewrite it through a temporary file and a rename, which is
 * slow on a loaded Windows machine: the tests that chain many writes get a generous timeout.
 */
const DISK_HEAVY_TIMEOUT_MS = 30000;

/**
 * With a 1500-byte bound and lines of about 219 bytes, the file holds 6 lines; the 7th write
 * rotates it down to 4 lines and the 10th write rotates it again: 10 writes give 2 rotations.
 */
const ROTATING_WRITES = 10;

/**
 * The history is written by the private `appendHistory` step of a job. Running whole jobs only
 * to produce history lines would test the job pipeline, not the rotation: the step is called
 * directly, and the file is read back raw and through the public `getPersistedHistory`.
 */
describe('SessionFinalizationJobService - bounded finalization history', () => {
  let tmpDir: string;
  let contentRoot: string;
  let historyPath: string;
  let logger: jest.Mocked<LoggerPort>;

  const buildService = (options?: { historyMaxBytes?: number }) =>
    new SessionFinalizationJobService(
      {} as unknown as SessionFinalizerService,
      {
        contentRootPath: contentRoot,
        publishedContentRoot: contentRoot,
      } as unknown as StagingManager,
      { findById: jest.fn(), save: jest.fn(), create: jest.fn() } as unknown as SessionRepository,
      logger,
      1,
      options
    );

  const append = (service: SessionFinalizationJobService, entry: FinalizationJob) =>
    (service as unknown as WithHistoryStep).appendHistory(entry);

  const job = (jobId: string): FinalizationJob => ({
    jobId,
    sessionId: 's1',
    status: 'failed',
    progress: 100,
    createdAt: new Date('2026-12-05T12:00:00.000Z'),
    error: 'x'.repeat(100),
  });

  /** A line written by an earlier run; all of them have the same length. */
  const oldLine = (index: number) =>
    JSON.stringify({
      jobId: `old-${String(index).padStart(3, '0')}`,
      sessionId: 's0',
      status: 'completed',
      progress: 100,
      createdAt: '2026-12-01T10:00:00.000Z',
      error: 'y'.repeat(80),
    });

  const givenHistory = async (lines: string[]) => {
    await fs.mkdir(path.dirname(historyPath), { recursive: true });
    await fs.writeFile(historyPath, lines.map((line) => `${line}\n`).join(''), 'utf8');
  };

  const readLines = async () =>
    (await fs.readFile(historyPath, 'utf8')).split('\n').filter((line) => line.length > 0);

  const sizeOf = async () => (await fs.stat(historyPath)).size;

  const parse = (line: string) => JSON.parse(line) as FinalizationJobHistoryEntry;

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'finalization-history-'));
    contentRoot = path.join(tmpDir, 'content');
    historyPath = path.join(contentRoot, '.admin', 'finalization-history.jsonl');
    logger = {
      child: jest.fn().mockReturnThis(),
      debug: jest.fn(),
      info: jest.fn(),
      warn: jest.fn(),
      error: jest.fn(),
    } as unknown as jest.Mocked<LoggerPort>;
  });

  afterEach(async () => {
    jest.restoreAllMocks();
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it('appends the line and keeps every earlier line when the file stays under the bound', async () => {
    const earlier = [oldLine(1), oldLine(2), oldLine(3)];
    await givenHistory(earlier);
    const before = await fs.readFile(historyPath, 'utf8');

    await append(buildService({ historyMaxBytes: 4096 }), job('new-1'));

    const after = await fs.readFile(historyPath, 'utf8');
    expect(after.startsWith(before)).toBe(true);
    const lines = await readLines();
    expect(lines.slice(0, -1)).toEqual(earlier);
    expect(parse(lines[lines.length - 1]).jobId).toBe('new-1');
  });

  it('keeps only the most recent complete lines within half the bound, then appends the new line', async () => {
    const maxBytes = 2000;
    const earlier = Array.from({ length: 30 }, (_, index) => oldLine(index));
    await givenHistory(earlier);
    expect(await sizeOf()).toBeGreaterThan(maxBytes);
    const expectedKept: string[] = [];
    let keptBytes = 0;
    for (const line of [...earlier].reverse()) {
      const lineBytes = Buffer.byteLength(line, 'utf8') + 1;
      if (keptBytes + lineBytes > maxBytes / 2) break;
      expectedKept.unshift(line);
      keptBytes += lineBytes;
    }
    expect(expectedKept.length).toBeGreaterThan(0);
    const service = buildService({ historyMaxBytes: maxBytes });

    await append(service, job('new-1'));

    const lines = await readLines();
    expect(lines.slice(0, -1)).toEqual(expectedKept);
    expect(parse(lines[lines.length - 1]).jobId).toBe('new-1');
    for (const line of lines) {
      expect(() => parse(line)).not.toThrow();
    }
    expect(await sizeOf()).toBeLessThanOrEqual(maxBytes);
    expect(await fs.readdir(path.dirname(historyPath))).toEqual(['finalization-history.jsonl']);

    const recent = await service.getPersistedHistory(2);
    expect(recent.map((entry) => entry.jobId)).toEqual([
      'new-1',
      parse(expectedKept[expectedKept.length - 1]).jobId,
    ]);
  });

  it(
    'never leaves the file above the bound after a write, over many successive writes',
    async () => {
      const maxBytes = 1500;
      const service = buildService({ historyMaxBytes: maxBytes });
      let rotations = 0;
      let previousCount = 0;

      for (let index = 0; index < ROTATING_WRITES; index++) {
        await append(service, job(`job-${index}`));

        expect(await sizeOf()).toBeLessThanOrEqual(maxBytes);
        const lines = await readLines();
        for (const line of lines) {
          expect(() => parse(line)).not.toThrow();
        }
        expect(parse(lines[lines.length - 1]).jobId).toBe(`job-${index}`);
        if (lines.length <= previousCount) rotations++;
        previousCount = lines.length;
      }

      expect(rotations).toBeGreaterThanOrEqual(2);
    },
    DISK_HEAVY_TIMEOUT_MS
  );

  it(
    'loses no line that must stay when concurrent writes rotate the file',
    async () => {
      const maxBytes = 1500;
      const service = buildService({ historyMaxBytes: maxBytes });
      const ids = Array.from({ length: ROTATING_WRITES }, (_, index) => `job-${index}`);

      await Promise.all(ids.map((id) => append(service, job(id))));

      expect(await sizeOf()).toBeLessThanOrEqual(maxBytes);
      const written = (await readLines()).map((line) => parse(line).jobId);
      expect(written.length).toBeGreaterThanOrEqual(2);
      // Fewer lines than writes: the file rotated at least once.
      expect(written.length).toBeLessThan(ids.length);
      // The writes are applied one after the other in call order: what remains is the most recent
      // run of lines, without a gap.
      expect(written).toEqual(ids.slice(ids.length - written.length));
    },
    DISK_HEAVY_TIMEOUT_MS
  );

  it.each<[string, number]>([
    ['under the bound', 4096],
    ['past the bound', 400],
  ])('drops a torn last line left without its newline, %s', async (_label, maxBytes) => {
    const earlier = [oldLine(1), oldLine(2)];
    await fs.mkdir(path.dirname(historyPath), { recursive: true });
    await fs.writeFile(
      historyPath,
      `${earlier.map((line) => `${line}\n`).join('')}{"jobId":"torn","sess`,
      'utf8'
    );

    await append(buildService({ historyMaxBytes: maxBytes }), job('new-1'));

    const raw = await fs.readFile(historyPath, 'utf8');
    expect(raw).not.toContain('torn');
    expect(raw.endsWith('\n')).toBe(true);
    const lines = await readLines();
    for (const line of lines) {
      expect(() => parse(line)).not.toThrow();
    }
    expect(parse(lines[lines.length - 1]).jobId).toBe('new-1');
    expect(lines.slice(0, -1).every((line) => earlier.includes(line))).toBe(true);
  });

  it.each<[string, string[]]>([
    ['an existing history', [oldLine(1), oldLine(2), oldLine(3)]],
    ['no history yet', []],
  ])(
    'reduces the file to the new line alone, above the bound, when one entry is larger than the bound, from %s',
    async (_label, earlier) => {
      if (earlier.length > 0) {
        await givenHistory(earlier);
      }
      const service = buildService({ historyMaxBytes: 50 });

      await append(service, job('new-1'));

      let lines = await readLines();
      expect(lines.map((line) => parse(line).jobId)).toEqual(['new-1']);

      await append(service, job('new-2'));

      lines = await readLines();
      expect(lines.map((line) => parse(line).jobId)).toEqual(['new-2']);
      expect(logger.warn).not.toHaveBeenCalled();
    }
  );

  it.each<[string, { historyMaxBytes?: number } | undefined]>([
    ['absent', undefined],
    ['0', { historyMaxBytes: 0 }],
  ])('never truncates the history when the bound is %s', async (_label, options) => {
    const earlier = Array.from({ length: 100 }, (_, index) => oldLine(index));
    await givenHistory(earlier);
    const before = await fs.readFile(historyPath, 'utf8');

    await append(buildService(options), job('new-1'));

    const after = await fs.readFile(historyPath, 'utf8');
    expect(after.startsWith(before)).toBe(true);
    const lines = await readLines();
    expect(lines).toHaveLength(earlier.length + 1);
    expect(parse(lines[lines.length - 1]).jobId).toBe('new-1');
  });

  it('does not throw and logs a warning when the history folder cannot be created', async () => {
    await fs.writeFile(contentRoot, 'not a folder', 'utf8');
    const service = buildService({ historyMaxBytes: 1000 });

    await expect(append(service, job('new-1'))).resolves.toBeUndefined();
    expect(logger.warn).toHaveBeenCalled();
  });

  it('still writes the next line after a failed write', async () => {
    // A folder in place of the history file makes the first write fail.
    await fs.mkdir(historyPath, { recursive: true });
    const service = buildService({ historyMaxBytes: 1000 });

    await expect(append(service, job('lost'))).resolves.toBeUndefined();
    expect(logger.warn).toHaveBeenCalled();

    await fs.rm(historyPath, { recursive: true, force: true });
    await append(service, job('kept'));

    const lines = await readLines();
    expect(lines.map((line) => parse(line).jobId)).toEqual(['kept']);
  });
});
