import { createHash, timingSafeEqual } from 'node:crypto';

import { type LoggerPort } from '@core-domain';
import type { NextFunction, Request, Response } from 'express';

import { type ApiClientKey, DEFAULT_API_CLIENT_ID } from '../../../config/env-config';

const BOM = String.fromCharCode(0xfeff);
const norm = (s: string | undefined) => {
  const value = s ?? '';
  return (value.startsWith(BOM) ? value.slice(1) : value).trim();
};

const sha256 = (value: string): Buffer => createHash('sha256').update(value).digest();

/**
 * Finds the client whose key hash matches the provided key. Every entry is compared, with a
 * constant-time comparison on fixed-size digests, so the timing tells neither the key nor its rank.
 */
const findClientId = (
  provided: string,
  clients: { id: string; hash: Buffer }[]
): string | undefined => {
  const providedHash = sha256(provided);
  let matched: string | undefined;
  for (const client of clients) {
    if (timingSafeEqual(providedHash, client.hash) && matched === undefined) {
      matched = client.id;
    }
  }
  return matched;
};

/**
 * Accepts the single `API_KEY` (client id `default`) and the per-client keys of `API_KEYS`.
 * The id of the matching client is recorded in `res.locals.apiClientId`.
 */
export function createApiKeyAuthMiddleware(
  expectedRaw: string,
  logger?: LoggerPort,
  clientKeys: ApiClientKey[] = []
) {
  const expected = norm(expectedRaw);
  const clients = [
    ...(expected ? [{ id: DEFAULT_API_CLIENT_ID, hash: sha256(expected) }] : []),
    ...clientKeys.map((client) => ({ id: client.id, hash: Buffer.from(client.hash, 'hex') })),
  ];

  return (req: Request, res: Response, next: NextFunction) => {
    const got = norm(req.get('x-api-key') ?? '');

    const logMeta = {
      method: req.method,
      path: req.path,
      gotLen: got.length,
      requestId: req.headers['x-request-id'],
    };

    if (clients.length === 0) {
      logger?.error('[auth] API key missing in server config', logMeta);
      return res.status(500).json({ ok: false, error: 'server misconfigured (API_KEY)' });
    }
    if (!got) {
      logger?.warn('[auth] Missing API key in request', logMeta);
      return res.status(401).json({ ok: false, error: 'missing api key' });
    }
    const apiClientId = findClientId(got, clients);
    if (!apiClientId) {
      logger?.warn('[auth] Invalid API key provided', logMeta);
      return res.status(403).json({ ok: false, error: 'Invalid API key' });
    }

    res.locals.apiClientId = apiClientId;
    logger?.debug('[auth] API key validated', { ...logMeta, apiClientId });
    next();
  };
}
