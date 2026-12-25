import { type AbortSessionHandler, type SessionRepository } from '@core-application';
import { type LoggerPort, type Session } from '@core-domain';

import { type StagingManager } from '../filesystem/staging-manager';
import { type KeyedMutex } from './keyed-mutex';

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const MINUTE_MS = 60 * 1000;

export type SessionRetentionDependencies = {
  sessionRepository: SessionRepository & {
    listRecent(limit: number): Promise<Session[]>;
    delete(sessionId: string): Promise<void>;
  };
  abortSessionHandler: Pick<AbortSessionHandler, 'handle'>;
  /** Publication intent of a session, dropped with it. */
  removeIntent?: (sessionId: string) => void;
  stagingManager: Pick<StagingManager, 'discardSession'>;
  locks: KeyedMutex;
  logger?: LoggerPort;
  /** Hours without activity after which a pending or active session is purged; 0 disables. */
  abandonAfterHours: number;
  /** Days after which a closed session is deleted; 0 (default) disables. */
  retentionDays?: number;
  intervalMinutes: number;
  now?: () => number;
};

export type SessionSweepResult = { aborted: string[]; deleted: string[] };

/**
 * Purges the sessions a client left pending or active: their staged notes, content and assets
 * are discarded, then the session is marked aborted. Then deletes the closed sessions (aborted,
 * or finished with a completed or failed finalization) older than the retention: residual
 * folders first, session file last. A session whose lock is held is never touched.
 */
export class SessionRetentionService {
  private timer?: ReturnType<typeof setInterval>;
  private readonly logger?: LoggerPort;
  private readonly now: () => number;
  private readonly retentionDays: number;

  constructor(private readonly deps: SessionRetentionDependencies) {
    this.logger = deps.logger?.child({ module: 'sessionRetention' });
    this.now = deps.now ?? Date.now;
    this.retentionDays = deps.retentionDays ?? 0;
  }

  private get enabled(): boolean {
    return this.deps.abandonAfterHours > 0 || this.retentionDays > 0;
  }

  start(): void {
    if (!this.enabled || this.timer) return;
    void this.sweep();
    this.timer = setInterval(() => void this.sweep(), this.deps.intervalMinutes * MINUTE_MS);
    if (this.timer.unref) {
      this.timer.unref();
    }
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = undefined;
    }
  }

  /** Never rejects: failures are logged and the session is retried on a later sweep. */
  async sweep(): Promise<SessionSweepResult> {
    const result: SessionSweepResult = { aborted: [], deleted: [] };
    if (!this.enabled) return result;

    let sessions: Session[];
    try {
      sessions = await this.deps.sessionRepository.listRecent(Number.MAX_SAFE_INTEGER);
    } catch (error) {
      this.logger?.error('Session retention: sessions cannot be listed', {
        error: errorMessage(error),
      });
      return result;
    }

    if (this.deps.abandonAfterHours > 0) {
      for (const candidate of sessions) {
        if (!this.isAbandoned(candidate) || this.deps.locks.isLocked(candidate.id)) continue;
        try {
          const done = await this.deps.locks.run(candidate.id, () => this.purge(candidate.id));
          if (done) result.aborted.push(candidate.id);
        } catch (error) {
          this.logger?.error('Abandoned session purge failed', {
            sessionId: candidate.id,
            error: errorMessage(error),
          });
        }
      }
    }

    if (this.retentionDays > 0) {
      // A session aborted by this sweep carries fresh activity: it waits for the full retention.
      const justAborted = new Set(result.aborted);
      for (const candidate of sessions) {
        if (
          justAborted.has(candidate.id) ||
          !this.isExpired(candidate) ||
          this.deps.locks.isLocked(candidate.id)
        ) {
          continue;
        }
        try {
          const done = await this.deps.locks.run(candidate.id, () => this.remove(candidate.id));
          if (done) result.deleted.push(candidate.id);
        } catch (error) {
          this.logger?.error('Closed session deletion failed', {
            sessionId: candidate.id,
            error: errorMessage(error),
          });
        }
      }
    }

    return result;
  }

  /** Runs under the session lock; returns false when the session no longer qualifies. */
  private async purge(sessionId: string): Promise<boolean> {
    const session = await this.deps.sessionRepository.findById(sessionId);
    if (!session || !this.isAbandoned(session)) return false;

    // Staging first: if it fails, the session stays active and is retried on a later sweep.
    await this.deps.stagingManager.discardSession(sessionId);
    await this.deps.abortSessionHandler.handle({ sessionId });
    this.deps.removeIntent?.(sessionId);

    this.logger?.info('Abandoned session purged and aborted', {
      sessionId,
      ageHours: Math.round((this.ageMs(session) / HOUR_MS) * 10) / 10,
    });
    return true;
  }

  /** Runs under the session lock; returns false when the session no longer qualifies. */
  private async remove(sessionId: string): Promise<boolean> {
    const session = await this.deps.sessionRepository.findById(sessionId);
    if (!session || !this.isExpired(session)) return false;

    // Session file last: if the folders cannot be discarded, a later sweep finds it again.
    await this.deps.stagingManager.discardSession(sessionId);
    await this.deps.sessionRepository.delete(sessionId);
    this.deps.removeIntent?.(sessionId);

    this.logger?.info('Closed session deleted', {
      sessionId,
      ageDays: Math.round((this.closedAgeMs(session) / DAY_MS) * 10) / 10,
    });
    return true;
  }

  private isAbandoned(session: Session): boolean {
    return (
      (session.status === 'pending' || session.status === 'active') &&
      this.ageMs(session) > this.deps.abandonAfterHours * HOUR_MS
    );
  }

  private isExpired(session: Session): boolean {
    const closed =
      session.status === 'aborted' ||
      (session.status === 'finished' &&
        (session.finalization?.state === 'completed' || session.finalization?.state === 'failed'));
    return closed && this.closedAgeMs(session) > this.retentionDays * DAY_MS;
  }

  /** A finished session also counts the last activity of its finalization, when valid. */
  private closedAgeMs(session: Session): number {
    const age = this.ageMs(session);
    if (session.status !== 'finished') return age;
    const finalizedAt = Date.parse(session.finalization?.updatedAt ?? '');
    return Number.isNaN(finalizedAt) ? age : Math.min(age, this.now() - finalizedAt);
  }

  /** Age since the last recorded activity on the session. */
  private ageMs(session: Session): number {
    return this.now() - new Date(session.updatedAt).getTime();
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
