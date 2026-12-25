import express from 'express';
import request from 'supertest';

import { hashAdminSecret } from '../../../../admin/admin-credential.util';
import { AdminSessionTokenService } from '../../../../admin/admin-session-token.service';
import { createAdminTokenAuthMiddleware } from '../../middleware/admin-token-auth.middleware';
import { ADMIN_CSRF_HEADER, ADMIN_SESSION_COOKIE } from '../../utils/admin-session.util';
import { createAdminAuthController } from '../admin-auth.controller';

const ADMIN_USER = 'admin';
const ADMIN_PASSWORD = 's3cret-password';

interface BuildOptions {
  bearerScriptsEnabled?: boolean;
  secureCookie?: boolean;
}

function buildApp(options: BuildOptions = {}) {
  const usernameHash = hashAdminSecret(ADMIN_USER);
  const passwordHash = hashAdminSecret(ADMIN_PASSWORD);
  const tokenService = new AdminSessionTokenService(`${usernameHash}:${passwordHash}`);

  const app = express();
  app.use(express.json());
  // Monté sous un préfixe, comme en production : le cookie doit être limité à ce chemin.
  const router = express.Router();
  router.use(createAdminAuthController({ usernameHash, passwordHash, ...options }, tokenService));
  router.use(createAdminTokenAuthMiddleware(tokenService, undefined, options));
  router.get('/summary', (_req, res) => res.status(200).json({ ok: true }));
  router.post('/controls', (_req, res) => res.status(200).json({ ok: true }));
  router.delete('/controls', (_req, res) => res.status(200).json({ ok: true }));
  app.use('/admin-api', router);

  return { app, tokenService };
}

async function login(app: express.Express) {
  return request(app).post('/admin-api/login').send({ user: ADMIN_USER, mdp: ADMIN_PASSWORD });
}

function sessionCookieHeader(response: request.Response): string {
  const cookies = ([] as string[]).concat(response.headers['set-cookie'] ?? []);
  const cookie = cookies.find((c) => c.startsWith(`${ADMIN_SESSION_COOKIE}=`));
  if (!cookie) {
    throw new Error('no admin session cookie');
  }
  return cookie;
}

/** Valeur `Cookie:` à renvoyer, comme le ferait le navigateur. */
function cookiePair(response: request.Response): string {
  return sessionCookieHeader(response).split(';')[0];
}

describe('admin auth flow', () => {
  describe('login', () => {
    it('sets an HttpOnly, SameSite=Strict session cookie scoped to the admin API path', async () => {
      const response = await login(buildApp().app);

      expect(response.status).toBe(200);
      const cookie = sessionCookieHeader(response);
      expect(cookie).toMatch(new RegExp(`^${ADMIN_SESSION_COOKIE}=[^;]+`));
      expect(cookie).toMatch(/;\s*HttpOnly/i);
      expect(cookie).toMatch(/;\s*SameSite=Strict/i);
      expect(cookie).toMatch(/;\s*Path=\/admin-api(;|$)/i);
      expect(cookie).toMatch(/;\s*Expires=/i);
    });

    it('marks the cookie Secure when configured', async () => {
      const response = await login(buildApp({ secureCookie: true }).app);

      expect(sessionCookieHeader(response)).toMatch(/;\s*Secure/i);
    });

    it('does not mark the cookie Secure over plain http when not configured', async () => {
      const response = await login(buildApp({ secureCookie: false }).app);

      expect(sessionCookieHeader(response)).not.toMatch(/;\s*Secure/i);
    });

    it('does not return the token in the body when bearer scripts are disabled', async () => {
      const response = await login(buildApp().app);

      expect(response.body.token).toBeUndefined();
      expect(typeof response.body.expiresAt).toBe('string');
    });

    it('returns the token in the body when bearer scripts are enabled', async () => {
      const response = await login(buildApp({ bearerScriptsEnabled: true }).app);

      expect(typeof response.body.token).toBe('string');
      expect(response.body.token.length).toBeGreaterThan(0);
    });

    it('rejects invalid credentials with 403 and sets no cookie', async () => {
      const response = await request(buildApp().app)
        .post('/admin-api/login')
        .send({ user: ADMIN_USER, mdp: 'wrong' });

      expect(response.status).toBe(403);
      expect(response.headers['set-cookie']).toBeUndefined();
    });

    it('rejects missing credentials with 401', async () => {
      const response = await request(buildApp().app).post('/admin-api/login').send({});

      expect(response.status).toBe(401);
    });

    it('ignores credentials passed in the query string', async () => {
      const response = await request(buildApp().app)
        .post(`/admin-api/login?user=${ADMIN_USER}&mdp=${ADMIN_PASSWORD}`)
        .send({});

      expect(response.status).toBe(401);
    });
  });

  describe('cookie session', () => {
    it('blocks protected routes without a session', async () => {
      const response = await request(buildApp().app).get('/admin-api/summary');

      expect(response.status).toBe(401);
    });

    it('allows a read with the session cookie alone', async () => {
      const { app } = buildApp();
      const cookie = cookiePair(await login(app));

      const response = await request(app).get('/admin-api/summary').set('Cookie', cookie);

      expect(response.status).toBe(200);
      expect(response.body).toEqual({ ok: true });
    });

    it.each(['post', 'delete'] as const)(
      'refuses a %s through the cookie without the CSRF header',
      async (method) => {
        const { app } = buildApp();
        const cookie = cookiePair(await login(app));

        const response = await request(app)[method]('/admin-api/controls').set('Cookie', cookie);

        expect(response.status).toBe(403);
      }
    );

    it('accepts a modifying request through the cookie with the CSRF header', async () => {
      const { app } = buildApp();
      const cookie = cookiePair(await login(app));

      const response = await request(app)
        .post('/admin-api/controls')
        .set('Cookie', cookie)
        .set(ADMIN_CSRF_HEADER, '1');

      expect(response.status).toBe(200);
    });

    it('rejects a garbage session cookie', async () => {
      const response = await request(buildApp().app)
        .get('/admin-api/summary')
        .set('Cookie', `${ADMIN_SESSION_COOKIE}=not.a.valid.token`);

      expect(response.status).toBe(401);
    });
  });

  describe('logout', () => {
    it('clears the cookie and revokes the session it carried', async () => {
      const { app } = buildApp();
      const cookie = cookiePair(await login(app));
      const before = await request(app).get('/admin-api/summary').set('Cookie', cookie);

      const logout = await request(app)
        .post('/admin-api/logout')
        .set('Cookie', cookie)
        .set(ADMIN_CSRF_HEADER, '1');
      // Un cookie volé avant la déconnexion reste refusé.
      const after = await request(app).get('/admin-api/summary').set('Cookie', cookie);

      expect(before.status).toBe(200);
      expect(logout.status).toBe(204);
      const cleared = sessionCookieHeader(logout);
      expect(cleared).toMatch(new RegExp(`^${ADMIN_SESSION_COOKIE}=;`));
      expect(cleared).toMatch(/;\s*Expires=Thu, 01 Jan 1970/i);
      expect(cleared).toMatch(/;\s*Path=\/admin-api(;|$)/i);
      expect(after.status).toBe(401);
    });

    it('does not revoke the cookie session without the CSRF header', async () => {
      const { app } = buildApp();
      const cookie = cookiePair(await login(app));

      const logout = await request(app).post('/admin-api/logout').set('Cookie', cookie);
      const after = await request(app).get('/admin-api/summary').set('Cookie', cookie);

      expect(logout.status).toBe(403);
      expect(after.status).toBe(200);
    });
  });

  describe('bearer token for scripts', () => {
    it('keeps the cookie session when another Authorization scheme is present', async () => {
      const { app } = buildApp({ bearerScriptsEnabled: true });
      const cookie = cookiePair(await login(app));

      const response = await request(app)
        .get('/admin-api/summary')
        .set('Authorization', 'Basic dXNlcjpwYXNz')
        .set('Cookie', cookie);

      expect(response.status).toBe(200);
    });

    it('refuses a bearer token by default', async () => {
      const { app, tokenService } = buildApp();
      const { token } = tokenService.createToken();

      const response = await request(app)
        .get('/admin-api/summary')
        .set('Authorization', `Bearer ${token}`);

      expect(response.status).toBe(401);
    });

    it('does not revoke on logout with a bearer token by default', async () => {
      const { app, tokenService } = buildApp();
      const { token } = tokenService.createToken();

      await request(app).post('/admin-api/logout').set('Authorization', `Bearer ${token}`);

      expect(tokenService.revokedTokenCount).toBe(0);
    });

    it('accepts a bearer token from login, without CSRF header, when enabled', async () => {
      const { app } = buildApp({ bearerScriptsEnabled: true });
      const token: string = (await login(app)).body.token;

      const read = await request(app)
        .get('/admin-api/summary')
        .set('Authorization', `Bearer ${token}`);
      const write = await request(app)
        .post('/admin-api/controls')
        .set('Authorization', `Bearer ${token}`);

      expect(read.status).toBe(200);
      expect(write.status).toBe(200);
    });

    it('rejects a bearer token once it has been logged out', async () => {
      const { app } = buildApp({ bearerScriptsEnabled: true });
      const token: string = (await login(app)).body.token;
      const before = await request(app)
        .get('/admin-api/summary')
        .set('Authorization', `Bearer ${token}`);

      const logout = await request(app)
        .post('/admin-api/logout')
        .set('Authorization', `Bearer ${token}`);
      const after = await request(app)
        .get('/admin-api/summary')
        .set('Authorization', `Bearer ${token}`);

      expect(before.status).toBe(200);
      expect(logout.status).toBe(204);
      expect(after.status).toBe(401);
    });

    it('rejects a garbage bearer token when enabled', async () => {
      const response = await request(buildApp({ bearerScriptsEnabled: true }).app)
        .get('/admin-api/summary')
        .set('Authorization', 'Bearer not.a.valid.token');

      expect(response.status).toBe(401);
    });

    it('still requires the CSRF header when a request carries a garbage bearer and a cookie', async () => {
      // Un en-tête Authorization invalide ne doit pas servir à contourner le contrôle CSRF.
      const { app } = buildApp({ bearerScriptsEnabled: true });
      const cookie = cookiePair(await login(app));

      const response = await request(app)
        .post('/admin-api/controls')
        .set('Cookie', cookie)
        .set('Authorization', 'Bearer not.a.valid.token');

      expect(response.status).not.toBe(200);
    });
  });
});
