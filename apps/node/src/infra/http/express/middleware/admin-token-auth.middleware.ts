import type { LoggerPort } from '@core-domain';
import type { NextFunction, Request, Response } from 'express';

import type { AdminSessionTokenService } from '../../../admin/admin-session-token.service';
import {
  type AdminSessionTransportOptions,
  readAdminSessionCredential,
} from '../utils/admin-session.util';

/**
 * Protège les routes du tableau de bord admin : exige un jeton de session émis
 * par le contrôleur de login. Le jeton vient du cookie HttpOnly (une requête
 * modifiante doit alors porter l'en-tête CSRF, sinon 403), ou de
 * `Authorization: Bearer <jeton>` si les scripts bearer sont autorisés.
 */
export function createAdminTokenAuthMiddleware(
  tokenService: AdminSessionTokenService,
  logger?: LoggerPort,
  options: AdminSessionTransportOptions = {}
) {
  const log = logger?.child({ module: 'adminTokenAuthMiddleware' });

  return (req: Request, res: Response, next: NextFunction) => {
    const credential = readAdminSessionCredential(req, options);
    if (credential.via === 'csrf-missing') {
      log?.warn('Admin request refused: missing CSRF header');
      return res.status(403).json({ ok: false, error: 'missing csrf header' });
    }

    const result = tokenService.validateToken(credential.token);

    if (!result.ok) {
      log?.warn('Admin session token rejected', { reason: result.reason });
      return res.status(401).json({ ok: false, error: 'invalid admin session' });
    }

    next();
  };
}
