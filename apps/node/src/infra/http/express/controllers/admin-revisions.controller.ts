import type { LoggerPort } from '@core-domain';
import express, { type Request, type Response, Router } from 'express';

import { type RevisionStore, RevisionUnavailableError } from '../../../filesystem/revision-store';
import {
  applyNosniffHeader,
  applySandboxHeaders,
  ASSET_SANDBOX_CSP,
  CONTENT_SANDBOX_CSP,
} from '../security-headers';
import { asyncRoute } from './async-route.util';

/**
 * Kept revisions: list, read-only view and rollback. Mounted behind the admin session, which
 * also asks for the CSRF header on a rollback.
 */
export function createAdminRevisionsController(
  revisions: RevisionStore,
  afterRollback: () => Promise<unknown>,
  /** True while a finalization is queued or running, even before it takes the lock. */
  isPublishing: () => boolean,
  logger?: LoggerPort
): Router {
  const router = Router();
  const log = logger?.child({ module: 'adminRevisionsController' });

  router.get('/revisions', (_req: Request, res: Response) => {
    res.status(200).json({ revisions: revisions.enabled ? revisions.list() : [] });
  });

  // What a revision holds, with the sandbox of the public routes: a stored script stays inert.
  for (const [segment, key, policy] of [
    ['content', 'contentRoot', CONTENT_SANDBOX_CSP],
    ['assets', 'assetsRoot', ASSET_SANDBOX_CSP],
  ] as const) {
    router.use(`/revisions/:revision/${segment}`, (req, res, next) => {
      let root: string;
      try {
        root = revisions.revisionRoots(String(req.params['revision']))[key];
      } catch (error) {
        if (!(error instanceof RevisionUnavailableError)) return next(error);
        return res.status(404).json({ error: 'revision_unavailable' });
      }
      express.static(root, {
        dotfiles: 'ignore',
        index: false,
        redirect: false,
        cacheControl: false,
        setHeaders: (response) => {
          applyNosniffHeader(response);
          applySandboxHeaders(response, policy);
        },
      })(req, res, next);
    });
  }

  router.post(
    '/revisions/:revision/rollback',
    asyncRoute(async (req: Request, res: Response) => {
      const revision = String(req.params['revision']);
      // Refused rather than queued: the publication running now would be served right after.
      if (isPublishing() || revisions.isBusy()) {
        return res.status(409).json({ ok: false, error: 'publication_in_progress' });
      }
      const release = await revisions.acquire();
      try {
        const from = revisions.currentRevision();
        revisions.rollback(revision);
        log?.warn('Publication rolled back', { from, to: revision });
        await afterRollback();
        return res.status(200).json({ ok: true, revision });
      } catch (error) {
        if (!(error instanceof RevisionUnavailableError)) throw error;
        return res.status(404).json({ ok: false, error: 'revision_unavailable' });
      } finally {
        release();
      }
    })
  );

  return router;
}
