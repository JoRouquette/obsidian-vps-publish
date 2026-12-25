import express from 'express';
import request from 'supertest';

import {
  createFinalizationEventsController,
  createFinalizationStreamAuthorizer,
  type FinalizationStreamAuth,
} from '../infra/http/express/controllers/finalization-events.controller';
import { FinalizationStreamTicketService } from '../infra/http/express/finalization-stream-ticket.service';
import { FinalizationStreamTokenService } from '../infra/http/express/finalization-stream-token.service';

describe('createFinalizationStreamAuthorizer', () => {
  const legacyTokens = new FinalizationStreamTokenService('authorizer-test-secret');
  const legacyToken = legacyTokens.createToken('session-1', 'job-1').token;
  const forgedLegacyToken = new FinalizationStreamTokenService('another-secret').createToken(
    'session-1',
    'job-1'
  ).token;

  // A probe mounted where the backpressure middleware sits, before routing,
  // records the authorizer's verdict on the real Express request. The router
  // behind it shows what the stream handler made of the same request: with no
  // job registered, a request it accepts ends in `job_not_found`.
  function probeApp({ legacyStreamToken = false } = {}) {
    const tickets = new FinalizationStreamTicketService();
    const auth: FinalizationStreamAuth = {
      tickets,
      legacyTokens: legacyStreamToken ? legacyTokens : undefined,
    };
    const authorize = createFinalizationStreamAuthorizer(auth);
    const verdicts: boolean[] = [];
    const app = express();
    app.use((req, _res, next) => {
      verdicts.push(authorize(req));
      next();
    });

    const jobService = {
      getJobStatus: () => undefined,
      subscribe: () => () => undefined,
    };
    app.use(createFinalizationEventsController(jobService as any, auth));

    return { app, verdicts, tickets };
  }

  describe('ticket in the Authorization header', () => {
    it.each([
      ['the canonical path', '/events/session/session-1/finalization', 'session-1'],
      ['a trailing slash', '/events/session/session-1/finalization/', 'session-1'],
      ['another letter case', '/EVENTS/Session/session-1/FINALIZATION', 'session-1'],
      ['an encoded session id', '/events/session/a%20b/finalization', 'a b'],
    ])('should authorize %s, as the stream handler does', async (_label, path, sessionId) => {
      const { app, verdicts, tickets } = probeApp();
      const { ticket } = tickets.issue(sessionId, 'job-1');

      const res = await request(app)
        .get(`${path}?jobId=job-1`)
        .set('Authorization', `Bearer ${ticket}`);

      expect(verdicts).toEqual([true]);
      expect(res.body.error).toBe('job_not_found');
    });

    // The authorizer runs first and must leave the ticket to the handler. The
    // handler consumes it: once it has, the ticket authorizes nothing more.
    it('should leave the ticket for the stream handler, which consumes it', async () => {
      const { app, verdicts, tickets } = probeApp();
      const { ticket } = tickets.issue('session-1', 'job-1');
      const send = () =>
        request(app)
          .get('/events/session/session-1/finalization?jobId=job-1')
          .set('Authorization', `Bearer ${ticket}`);

      const first = await send();
      const second = await send();

      expect(verdicts).toEqual([true, false]);
      expect(first.body.error).toBe('job_not_found');
      expect(second.body.error).toBe('invalid');
    });

    it.each([
      ['a ticket for another session', 'session-2', 'job-1', 'Bearer', 'scope_mismatch'],
      ['a ticket for another job', 'session-1', 'job-2', 'Bearer', 'scope_mismatch'],
      ['another scheme', 'session-1', 'job-1', 'Basic', 'missing'],
    ])(
      'should refuse %s, as the stream handler does',
      async (_label, sessionId, jobId, scheme, handlerError) => {
        const { app, verdicts, tickets } = probeApp();
        const { ticket } = tickets.issue(sessionId, jobId);

        const res = await request(app)
          .get('/events/session/session-1/finalization?jobId=job-1')
          .set('Authorization', `${scheme} ${ticket}`);

        expect(verdicts).toEqual([false]);
        expect(res.body.error).toBe(handlerError);
      }
    );

    it.each([
      ['an unknown ticket', 'Bearer not-a-ticket', 'invalid'],
      ['no credential', undefined, 'missing'],
    ])('should refuse %s, as the stream handler does', async (_label, header, handlerError) => {
      const { app, verdicts } = probeApp();

      const req = request(app).get('/events/session/session-1/finalization?jobId=job-1');
      const res = await (header ? req.set('Authorization', header) : req);

      expect(verdicts).toEqual([false]);
      expect(res.body.error).toBe(handlerError);
    });

    it.each([
      ['a longer path', '/events/session/session-1/finalization/extra'],
      ['a malformed escape in the session id', '/events/session/%E0%A4%A/finalization'],
    ])('should refuse %s without throwing', async (_label, path) => {
      const { app, verdicts, tickets } = probeApp();
      const { ticket } = tickets.issue('session-1', 'job-1');

      const res = await request(app)
        .get(`${path}?jobId=job-1`)
        .set('Authorization', `Bearer ${ticket}`);

      expect(verdicts).toEqual([false]);
      expect(res.body.error).toBeUndefined();
    });
  });

  describe('legacy token in the query', () => {
    it('should refuse a valid signed token by default, as the stream handler does', async () => {
      const { app, verdicts } = probeApp();

      const res = await request(app).get(
        `/events/session/session-1/finalization?jobId=job-1&token=${legacyToken}`
      );

      expect(verdicts).toEqual([false]);
      expect(res.body.error).toBe('legacy_token_disabled');
    });

    it.each([
      ['a valid token', `token=${legacyToken}`, true, 'job_not_found'],
      [
        'a duplicated token, the valid one first',
        `token=${legacyToken}&token=${forgedLegacyToken}`,
        true,
        'job_not_found',
      ],
      ['a forged token', `token=${forgedLegacyToken}`, false, 'invalid'],
      [
        'a duplicated token, the forged one first',
        `token=${forgedLegacyToken}&token=${legacyToken}`,
        false,
        'invalid',
      ],
    ])(
      'should judge %s when enabled, as the stream handler does',
      async (_label, query, verdict, handlerError) => {
        const { app, verdicts } = probeApp({ legacyStreamToken: true });

        const res = await request(app).get(
          `/events/session/session-1/finalization?jobId=job-1&${query}`
        );

        expect(verdicts).toEqual([verdict]);
        expect(res.body.error).toBe(handlerError);
      }
    );
  });
});
