import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { ConsoleLogger } from '../infra/logging/console-logger';

const mentions = (text: string, p: string): boolean =>
  text.includes(p) || text.includes(JSON.stringify(p).slice(1, -1));

describe('ConsoleLogger file write failure', () => {
  const originalConsole = { ...console };
  let logs: string[];
  let tempDir: string;
  let stderrSpy: jest.SpyInstance;

  const stderrLines = (p: string): string[] =>
    stderrSpy.mock.calls.map((call) => String(call[0])).filter((text) => mentions(text, p));

  // A path whose parent "directory" is an existing file cannot be written on Windows or Linux.
  const unwritablePath = (name: string): string => {
    const blocker = path.join(tempDir, name);
    fs.writeFileSync(blocker, 'not a directory');
    return path.join(blocker, 'sub', 'node.log');
  };

  beforeEach(() => {
    logs = [];
    console.debug = console.log = console.warn = console.error = (msg: string) => logs.push(msg);
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'console-logger-fail-'));
    stderrSpy = jest.spyOn(process.stderr, 'write').mockImplementation(() => true);
  });

  afterEach(() => {
    stderrSpy.mockRestore();
    Object.assign(console, originalConsole);
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('does not throw when the log file cannot be written', () => {
    const logger = new ConsoleLogger({ level: 'info', filePath: unwritablePath('blocker') });
    expect(() => logger.info('hello')).not.toThrow();
  });

  it('reports a given failure cause only once on stderr', () => {
    const filePath = unwritablePath('blocker');
    const logger = new ConsoleLogger({ level: 'info', filePath });

    for (let i = 0; i < 5; i++) {
      logger.info(`message ${i}`);
    }

    const lines = stderrLines(filePath);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/\bE[A-Z]+\b/);
  });

  it('reports again when the failure cause changes', () => {
    const firstPath = unwritablePath('blocker-a');
    const secondPath = unwritablePath('blocker-b');

    new ConsoleLogger({ level: 'info', filePath: firstPath }).info('first');
    new ConsoleLogger({ level: 'info', filePath: firstPath }).info('first again');
    new ConsoleLogger({ level: 'info', filePath: secondPath }).info('second');

    expect(stderrLines(firstPath)).toHaveLength(1);
    expect(stderrLines(secondPath)).toHaveLength(1);
  });

  it('does not report again from a child logger for an already reported cause', () => {
    const filePath = unwritablePath('blocker');
    const logger = new ConsoleLogger({ level: 'info', filePath });

    logger.info('parent');
    const child = logger.child({ module: 'm1' });
    child.info('child');
    child.child({ op: 'x' }).warn('grandchild');

    expect(stderrLines(filePath)).toHaveLength(1);
  });

  it('keeps writing to the console when the file write fails', () => {
    const logger = new ConsoleLogger({ level: 'info', filePath: unwritablePath('blocker') });

    logger.info('still visible');
    logger.error('also visible');

    expect(logs.some((l) => l.includes('still visible'))).toBe(true);
    expect(logs.some((l) => l.includes('also visible'))).toBe(true);
  });
});
