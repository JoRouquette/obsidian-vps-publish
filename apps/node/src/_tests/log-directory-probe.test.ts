import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { probeLogDirectory } from '../infra/logging/log-directory-probe';

const mentions = (text: string, p: string): boolean =>
  text.includes(p) || text.includes(JSON.stringify(p).slice(1, -1));

describe('probeLogDirectory', () => {
  let tempDir: string;
  let stderrSpy: jest.SpyInstance;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'log-probe-'));
    stderrSpy = jest.spyOn(process.stderr, 'write').mockImplementation(() => true);
  });

  afterEach(() => {
    stderrSpy.mockRestore();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('creates the directory and reports it writable without stderr output', () => {
    const logDir = path.join(tempDir, 'nested', 'logs');
    const filePath = path.join(logDir, 'node.log');

    const result = probeLogDirectory(filePath);

    expect(result).toEqual({ writable: true });
    expect(fs.statSync(logDir).isDirectory()).toBe(true);
    expect(stderrSpy).not.toHaveBeenCalled();
  });

  it('reports not writable and warns on stderr when the parent is a file', () => {
    const blocker = path.join(tempDir, 'blocker');
    fs.writeFileSync(blocker, 'not a directory');
    const filePath = path.join(blocker, 'sub', 'node.log');

    let result: ReturnType<typeof probeLogDirectory> | undefined;
    expect(() => {
      result = probeLogDirectory(filePath);
    }).not.toThrow();

    expect(result?.writable).toBe(false);
    const probed = result;
    if (probed === undefined || probed.writable !== false) {
      throw new Error('expected a not-writable probe result');
    }
    expect(probed.code).toMatch(/^E[A-Z]+$/);
    const lines = stderrSpy.mock.calls.map((call) => String(call[0]));
    expect(lines).toHaveLength(1);
    expect(mentions(lines[0], path.dirname(filePath)) || mentions(lines[0], filePath)).toBe(true);
    expect(lines[0]).toContain(probed.code);
  });

  it('writes to an injected stderr writer when provided', () => {
    const blocker = path.join(tempDir, 'blocker');
    fs.writeFileSync(blocker, 'not a directory');
    const writer = jest.fn();

    const result = probeLogDirectory(path.join(blocker, 'node.log'), writer);

    expect(result.writable).toBe(false);
    expect(writer).toHaveBeenCalledTimes(1);
    expect(stderrSpy).not.toHaveBeenCalled();
  });
});
