import { randomBytes } from 'node:crypto';

/** Lifetime of a ticket: long enough to open the stream right after the POST, no more. */
export const FINALIZATION_STREAM_TICKET_TTL_MS = 30_000;

export type FinalizationStreamTicketCheck =
  | { ok: true }
  | { ok: false; reason: 'missing' | 'invalid' | 'expired' | 'scope_mismatch' };

interface TicketScope {
  sessionId: string;
  jobId: string;
  expiresAtMs: number;
}

/**
 * Single-use tickets that open one finalization stream. A ticket is issued by
 * an API-key route, travels in the `Authorization` header — never in a URL,
 * where proxies and logs would keep it — and is burnt by the first stream
 * request that presents it.
 *
 * In memory: a restart only loses tickets that expire 30 s later anyway, and the
 * API runs as a single instance (see the session lock in the session controller).
 */
export class FinalizationStreamTicketService {
  private readonly tickets = new Map<string, TicketScope>();

  issue(sessionId: string, jobId: string): { ticket: string; expiresAt: string } {
    this.purgeExpired();
    const ticket = randomBytes(32).toString('base64url');
    const expiresAtMs = Date.now() + FINALIZATION_STREAM_TICKET_TTL_MS;
    this.tickets.set(ticket, { sessionId, jobId, expiresAtMs });
    return { ticket, expiresAt: new Date(expiresAtMs).toISOString() };
  }

  /** Validates without consuming: for the backpressure check that runs before routing. */
  check(
    ticket: string | undefined,
    sessionId: string,
    jobId: string
  ): FinalizationStreamTicketCheck {
    if (!ticket) {
      return { ok: false, reason: 'missing' };
    }

    const scope = this.tickets.get(ticket);
    if (!scope) {
      return { ok: false, reason: 'invalid' };
    }

    if (scope.expiresAtMs <= Date.now()) {
      return { ok: false, reason: 'expired' };
    }

    if (scope.sessionId !== sessionId || scope.jobId !== jobId) {
      return { ok: false, reason: 'scope_mismatch' };
    }

    return { ok: true };
  }

  /** Validates and burns the ticket, whatever the outcome: it is never accepted twice. */
  consume(
    ticket: string | undefined,
    sessionId: string,
    jobId: string
  ): FinalizationStreamTicketCheck {
    const result = this.check(ticket, sessionId, jobId);
    if (ticket) {
      this.tickets.delete(ticket);
    }
    return result;
  }

  private purgeExpired(): void {
    const now = Date.now();
    for (const [ticket, scope] of this.tickets) {
      if (scope.expiresAtMs <= now) {
        this.tickets.delete(ticket);
      }
    }
  }
}
