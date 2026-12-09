import fs from 'node:fs';
import path from 'node:path';

export type LogDirectoryProbeResult = { writable: true } | { writable: false; code: string };

/**
 * Checks at startup that the log file can be written, and warns on stderr otherwise.
 * Never throws: the server keeps running with console-only logs.
 */
export function probeLogDirectory(
  filePath: string,
  stderrWriter: (line: string) => void = (line) => process.stderr.write(line)
): LogDirectoryProbeResult {
  try {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.closeSync(fs.openSync(filePath, 'a'));
    return { writable: true };
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code ?? 'UNKNOWN';
    const message = err instanceof Error ? err.message : String(err);
    try {
      stderrWriter(
        `[LogDirectoryProbe] log file ${filePath} is not writable (${code}): ${message}; logs go to the console only\n`
      );
    } catch {
      // Never let the warning itself break startup.
    }
    return { writable: false, code };
  }
}
