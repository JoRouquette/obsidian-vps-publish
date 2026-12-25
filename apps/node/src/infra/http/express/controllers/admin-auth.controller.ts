import type { LoggerPort } from '@core-domain';
import { type Request, type Response, Router } from 'express';

import { verifyAdminSecret } from '../../../admin/admin-credential.util';
import type { AdminSessionTokenService } from '../../../admin/admin-session-token.service';
import { createLoginThrottle, type LoginThrottle } from '../../../admin/login-throttle';
import {
  ADMIN_SESSION_COOKIE,
  adminSessionCookieOptions,
  readAdminSessionCredential,
} from '../utils/admin-session.util';
import { asyncRoute } from './async-route.util';

const MAX_LOGIN_FAILURES = 5;
const LOGIN_FAILURE_WINDOW_MS = 60_000;
// Bounds the work scrypt does on attacker-controlled input.
const MAX_CREDENTIAL_LENGTH = 1024;
// Size above which idle per-IP limiters are purged on the next new client.
const MAX_TRACKED_CLIENTS = 1000;

interface AdminAuthConfig {
  usernameHash: string;
  passwordHash: string;
  /** Renvoie le jeton au login et accepte le bearer à la déconnexion (scripts). */
  bearerScriptsEnabled?: boolean;
  /** Force l'attribut Secure du cookie (production). */
  secureCookie?: boolean;
}

function readBodyString(body: unknown, keys: string[]): string | undefined {
  if (typeof body !== 'object' || body === null) {
    return undefined;
  }
  const record = body as Record<string, unknown>;
  return keys
    .map((key) => record[key])
    .find((value): value is string => typeof value === 'string' && value.length > 0);
}

/**
 * Expose `POST /login`, qui échange les identifiants admin (lus dans le corps,
 * jamais dans la query) contre un jeton de session de courte durée posé en
 * cookie `HttpOnly; SameSite=Strict`. Le mot de passe n'est ni conservé ni
 * renvoyé par le client. `POST /logout` révoque le jeton présenté (cookie, ou
 * bearer si les scripts sont autorisés) et efface le cookie.
 */
export function createAdminAuthController(
  config: AdminAuthConfig,
  tokenService: AdminSessionTokenService,
  logger?: LoggerPort,
  now: () => number = () => performance.now()
): Router {
  const router = Router();
  const log = logger?.child({ module: 'adminAuthController' });

  // One limiter per client IP. `req.ip` is the real client only when the app's `trust proxy`
  // matches the proxies in front of node (TRUST_PROXY); otherwise it is the proxy itself and
  // every client shares one limiter.
  const throttles = new Map<string, LoginThrottle>();
  const throttleFor = (ip: string): LoginThrottle => {
    let throttle = throttles.get(ip);
    if (!throttle) {
      // Idle limiters hold nothing worth keeping: drop them so the map follows recent failures.
      if (throttles.size >= MAX_TRACKED_CLIENTS) {
        for (const [key, candidate] of throttles) {
          if (candidate.isIdle()) {
            throttles.delete(key);
          }
        }
      }
      throttle = createLoginThrottle({
        maxFailures: MAX_LOGIN_FAILURES,
        windowMs: LOGIN_FAILURE_WINDOW_MS,
        now,
      });
      throttles.set(ip, throttle);
    }
    return throttle;
  };

  router.post(
    '/login',
    asyncRoute(async (req: Request, res: Response) => {
      const user = readBodyString(req.body, ['user', 'username']);
      const password = readBodyString(req.body, ['mdp', 'password']);

      if (!user || !password) {
        return res.status(401).json({ ok: false, error: 'missing admin credentials' });
      }

      if (user.length > MAX_CREDENTIAL_LENGTH || password.length > MAX_CREDENTIAL_LENGTH) {
        return res.status(400).json({ ok: false, error: 'admin credentials too long' });
      }

      const attempt = throttleFor(req.ip ?? 'unknown').tryAcquire();
      if (!attempt.ok) {
        if (attempt.blockStarted) {
          log?.warn('Admin login rate limited');
        }
        res.setHeader('Retry-After', String(attempt.retryAfterSeconds));
        return res.status(429).json({ ok: false, error: 'too many admin login attempts' });
      }

      let isValid: boolean | undefined;
      try {
        // Both checks always run so the response time does not reveal which one failed.
        const results = await Promise.all([
          verifyAdminSecret(user, config.usernameHash),
          verifyAdminSecret(password, config.passwordHash),
        ]);
        isValid = results.every(Boolean);
      } finally {
        // A thrown verification is a server error, not a wrong guess: it frees the slot uncounted.
        attempt.release(isValid === false);
      }

      if (!isValid) {
        log?.warn('Invalid admin credentials');
        return res.status(403).json({ ok: false, error: 'invalid admin credentials' });
      }

      const { token, expiresAt, expiresAtMs } = tokenService.createToken();
      res.cookie(ADMIN_SESSION_COOKIE, token, {
        ...adminSessionCookieOptions(req, config.secureCookie ?? false),
        expires: new Date(expiresAtMs),
      });
      // Le jeton ne sort dans le corps que pour les scripts bearer : l'UI n'en a pas besoin.
      return res
        .status(200)
        .json(config.bearerScriptsEnabled ? { token, expiresAt } : { expiresAt });
    })
  );

  // 204 dans tous les cas où la requête est recevable : la déconnexion est idempotente et ne
  // révèle pas si le jeton était valide. Par cookie, l'en-tête CSRF est exigé (403 sinon).
  router.post('/logout', (req: Request, res: Response) => {
    const credential = readAdminSessionCredential(req, config);
    if (credential.via === 'csrf-missing') {
      return res.status(403).json({ ok: false, error: 'missing csrf header' });
    }
    tokenService.revokeToken(credential.token);
    res.clearCookie(
      ADMIN_SESSION_COOKIE,
      adminSessionCookieOptions(req, config.secureCookie ?? false)
    );
    return res.status(204).end();
  });

  return router;
}
