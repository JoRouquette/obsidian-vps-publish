import { FinalizationStreamTicketService } from '../infra/http/express/finalization-stream-ticket.service';

describe('FinalizationStreamTicketService', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it('issues a ticket accepted once for its session and job', () => {
    const tickets = new FinalizationStreamTicketService();
    const { ticket } = tickets.issue('session-1', 'job-1');

    expect(tickets.consume(ticket, 'session-1', 'job-1')).toEqual({ ok: true });
  });

  it('refuses a ticket used a second time', () => {
    const tickets = new FinalizationStreamTicketService();
    const { ticket } = tickets.issue('session-1', 'job-1');
    tickets.consume(ticket, 'session-1', 'job-1');

    expect(tickets.consume(ticket, 'session-1', 'job-1')).toEqual({
      ok: false,
      reason: 'invalid',
    });
  });

  // The backpressure middleware checks the ticket before routing; the stream
  // handler consumes it. A check that burned it would refuse every exempt stream.
  it('checks a ticket without consuming it', () => {
    const tickets = new FinalizationStreamTicketService();
    const { ticket } = tickets.issue('session-1', 'job-1');

    expect(tickets.check(ticket, 'session-1', 'job-1')).toEqual({ ok: true });
    expect(tickets.check(ticket, 'session-1', 'job-1')).toEqual({ ok: true });
    expect(tickets.consume(ticket, 'session-1', 'job-1')).toEqual({ ok: true });
  });

  it('expires a ticket 30 s after it is issued', () => {
    jest.useFakeTimers({ now: new Date('2026-12-10T10:00:00.000Z') });
    const tickets = new FinalizationStreamTicketService();
    const late = tickets.issue('session-1', 'job-1');
    const onTime = tickets.issue('session-1', 'job-1');

    expect(onTime.expiresAt).toBe('2026-12-10T10:00:30.000Z');

    jest.advanceTimersByTime(29_999);
    expect(tickets.consume(onTime.ticket, 'session-1', 'job-1')).toEqual({ ok: true });

    jest.advanceTimersByTime(1);
    expect(tickets.check(late.ticket, 'session-1', 'job-1')).toEqual({
      ok: false,
      reason: 'expired',
    });
    expect(tickets.consume(late.ticket, 'session-1', 'job-1')).toEqual({
      ok: false,
      reason: 'expired',
    });
  });

  it.each([
    ['another session', 'session-2', 'job-1'],
    ['another job', 'session-1', 'job-2'],
  ])('refuses a ticket presented for %s, and burns it', (_label, sessionId, jobId) => {
    const tickets = new FinalizationStreamTicketService();
    const { ticket } = tickets.issue('session-1', 'job-1');

    expect(tickets.consume(ticket, sessionId, jobId)).toEqual({
      ok: false,
      reason: 'scope_mismatch',
    });
    expect(tickets.consume(ticket, 'session-1', 'job-1')).toEqual({
      ok: false,
      reason: 'invalid',
    });
  });

  it('refuses a missing or unknown ticket', () => {
    const tickets = new FinalizationStreamTicketService();

    expect(tickets.consume(undefined, 'session-1', 'job-1')).toEqual({
      ok: false,
      reason: 'missing',
    });
    expect(tickets.check('not-a-ticket', 'session-1', 'job-1')).toEqual({
      ok: false,
      reason: 'invalid',
    });
  });

  it('issues unpredictable tickets', () => {
    const tickets = new FinalizationStreamTicketService();
    const first = tickets.issue('session-1', 'job-1').ticket;
    const second = tickets.issue('session-1', 'job-1').ticket;

    expect(first).not.toBe(second);
    expect(first).toMatch(/^[\w-]{43}$/);
  });
});
