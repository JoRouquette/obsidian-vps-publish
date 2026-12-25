import type { CookieOptions, Request } from 'express';

import { extractBearerToken } from './bearer-token.util';

/** Cookie HttpOnly qui porte la session admin : le JavaScript de la page ne le lit jamais. */
export const ADMIN_SESSION_COOKIE = 'admin_session';

/**
 * En-tête exigé sur les requêtes modifiantes authentifiées par le cookie. Un site tiers ne peut
 * pas l'ajouter à une requête cross-origin sans pré-vol CORS, que le serveur n'accorde pas.
 */
export const ADMIN_CSRF_HEADER = 'X-Admin-CSRF';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export interface AdminSessionTransportOptions {
  /** Accepte `Authorization: Bearer` pour les scripts (ADMIN_BEARER_SCRIPTS_ENABLED). */
  bearerScriptsEnabled?: boolean;
}

export interface AdminSessionCredential {
  token: string | undefined;
  via: 'bearer' | 'cookie' | 'none' | 'csrf-missing';
}

/**
 * Jeton de session présenté par la requête. Le bearer, s'il est autorisé et présent, l'emporte :
 * un navigateur ne l'envoie jamais de lui-même, il n'a donc pas besoin du contrôle CSRF. Le cookie,
 * lui, part automatiquement : une méthode modifiante doit porter l'en-tête CSRF.
 */
export function readAdminSessionCredential(
  req: Request,
  options: AdminSessionTransportOptions
): AdminSessionCredential {
  // Un autre schéma (Basic posé par un proxy, par exemple) ne masque pas le cookie.
  const bearer = options.bearerScriptsEnabled ? extractBearerToken(req) : undefined;
  if (bearer !== undefined) {
    return { token: bearer, via: 'bearer' };
  }

  const token = readCookie(req, ADMIN_SESSION_COOKIE);
  if (token === undefined) {
    return { token: undefined, via: 'none' };
  }
  if (!SAFE_METHODS.has(req.method) && !req.header(ADMIN_CSRF_HEADER)) {
    return { token: undefined, via: 'csrf-missing' };
  }
  return { token, via: 'cookie' };
}

/** Attributs du cookie de session ; `clearCookie` doit recevoir les mêmes pour l'effacer. */
export function adminSessionCookieOptions(req: Request, secureCookie: boolean): CookieOptions {
  return {
    httpOnly: true,
    // Forcé en production ; ailleurs (dev en http), seulement si la requête est en https.
    secure: secureCookie || req.secure,
    sameSite: 'strict',
    // Limité au chemin de l'API admin : le site public ne le reçoit pas.
    path: req.baseUrl || '/',
  };
}

function readCookie(req: Request, name: string): string | undefined {
  const header = req.header('cookie');
  if (!header) {
    return undefined;
  }
  for (const part of header.split(';')) {
    const separator = part.indexOf('=');
    if (separator > 0 && part.slice(0, separator).trim() === name) {
      const value = part.slice(separator + 1).trim();
      return value.length > 0 ? value : undefined;
    }
  }
  return undefined;
}
