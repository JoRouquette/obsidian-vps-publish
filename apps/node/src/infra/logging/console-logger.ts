import fs from 'node:fs';
import path from 'node:path';

import { type LoggerPort, LogLevel, type LogMeta, type OperationContext } from '@core-domain';

type ConsoleLevel = 'debug' | 'info' | 'warn' | 'error';

export interface ConsoleLoggerOptions {
  level?: ConsoleLevel | LogLevel;
  context?: OperationContext;
  filePath?: string;
}

// Shared across instances and child loggers so each cause is reported once per process.
const reportedFileWriteFailures = new Set<string>();

function reportFileWriteFailure(filePath: string, err: unknown): void {
  const code = (err as NodeJS.ErrnoException)?.code ?? 'UNKNOWN';
  const key = `${code}:${filePath}`;
  if (reportedFileWriteFailures.has(key)) {
    return;
  }
  reportedFileWriteFailures.add(key);

  const message = err instanceof Error ? err.message : String(err);
  try {
    process.stderr.write(
      `[ConsoleLogger] cannot write log file ${filePath} (${code}): ${message}\n`
    );
  } catch {
    // stderr itself is unavailable; nothing else to do.
  }
}

export class ConsoleLogger implements LoggerPort {
  private _level: LogLevel;
  private readonly context: OperationContext;
  private readonly filePath?: string;

  private static levelOrder: Record<ConsoleLevel, number> = {
    debug: 10,
    info: 20,
    warn: 30,
    error: 40,
  };

  constructor(options: ConsoleLoggerOptions = {}) {
    this._level = this.normalizeLevel(options.level ?? 'info');
    this.context = options.context ?? {};
    this.filePath = options.filePath;
  }

  set level(level: LogLevel) {
    this._level = level;
  }

  get level(): LogLevel {
    return this._level;
  }

  child(context: OperationContext, level?: LogLevel): LoggerPort {
    return new ConsoleLogger({
      level: level ?? this._level,
      context: { ...this.context, ...context },
      filePath: this.filePath,
    });
  }

  debug(message: string, meta?: LogMeta): void {
    this.log(LogLevel.debug, message, meta);
  }

  info(message: string, meta?: LogMeta): void {
    this.log(LogLevel.info, message, meta);
  }

  warn(message: string, meta?: LogMeta): void {
    this.log(LogLevel.warn, message, meta);
  }

  error(message: string, meta?: LogMeta): void {
    this.log(LogLevel.error, message, meta);
  }

  private log(level: LogLevel, message: string, meta?: LogMeta): void {
    const normalized = this.levelToConsole(level);
    const current = this.levelToConsole(this._level);

    if (ConsoleLogger.levelOrder[normalized] < ConsoleLogger.levelOrder[current]) {
      return;
    }

    const payload = {
      level: normalized,
      message,
      ...this.context,
      ...(meta ? this.serializeMeta(meta) : {}),
      timestamp: new Date().toISOString(),
    };

    const line = JSON.stringify(payload);
    this.writeToFile(line);

    switch (normalized) {
      case 'debug':
        console.debug(line);
        break;
      case 'info':
        console.log(line);
        break;
      case 'warn':
        console.warn(line);
        break;
      case 'error':
        console.error(line);
        break;
    }
  }

  private writeToFile(line: string): void {
    if (!this.filePath) {
      return;
    }

    try {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
      fs.appendFileSync(this.filePath, `${line}\n`, 'utf8');
    } catch (err) {
      // Report on stderr, never through the logger itself, to avoid recursion.
      reportFileWriteFailure(this.filePath, err);
    }
  }

  private normalizeLevel(level: ConsoleLevel | LogLevel): LogLevel {
    if (typeof level === 'number') {
      return level;
    }
    switch (level) {
      case 'debug':
        return LogLevel.debug;
      case 'warn':
        return LogLevel.warn;
      case 'error':
        return LogLevel.error;
      case 'info':
      default:
        return LogLevel.info;
    }
  }

  private levelToConsole(level: LogLevel): ConsoleLevel {
    switch (level) {
      case LogLevel.debug:
        return 'debug';
      case LogLevel.warn:
        return 'warn';
      case LogLevel.error:
        return 'error';
      case LogLevel.info:
      default:
        return 'info';
    }
  }

  private serializeMeta(meta: LogMeta): Record<string, unknown> {
    const serialized: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(meta)) {
      if (value instanceof Error) {
        const errorObj: Record<string, unknown> = {
          name: value.name,
          message: value.message,
          stack: value.stack,
        };
        // Check for cause property (ES2022+)
        if ('cause' in value && value.cause !== undefined) {
          errorObj.cause = value.cause;
        }
        serialized[key] = errorObj;
      } else if (value && typeof value === 'object' && 'err' in value) {
        // Handle nested err property
        serialized[key] = this.serializeMeta(value as LogMeta);
      } else {
        serialized[key] = value;
      }
    }
    return serialized;
  }
}
