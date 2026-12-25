import { type LoggerPort } from '@core-domain';
import { type Request, type Response, Router } from 'express';

import { type RevisionStore } from '../../../filesystem/revision-store';
import { type StagingManager } from '../../../filesystem/staging-manager';
import { VpsCleanupBodyDto } from '../dto/vps-cleanup-body.dto';
import { asyncRoute } from './async-route.util';

export function createMaintenanceController(
  stagingManager: StagingManager,
  logger?: LoggerPort,
  revisions?: RevisionStore,
  /** Called once the site is emptied, so that no cache keeps serving it. */
  afterPurge?: () => Promise<void>
): Router {
  const router = Router();
  const log = logger?.child({ module: 'maintenanceController' });

  router.post(
    '/maintenance/cleanup',
    asyncRoute(async (req: Request, res: Response) => {
      const routeLogger = log?.child({ route: '/maintenance/cleanup', method: 'POST' });

      const parsed = VpsCleanupBodyDto.safeParse(req.body);
      if (!parsed.success) {
        routeLogger?.warn('Invalid cleanup payload', { error: parsed.error });
        return res.status(400).json({ status: 'invalid_payload' });
      }

      try {
        routeLogger?.warn('Executing VPS cleanup', {
          targetName: parsed.data.targetName,
          apiClientId: res.locals.apiClientId,
        });
        const purge = async () => {
          await revisions?.purge();
          await stagingManager.purgeAll();
          await afterPurge?.();
        };
        await (revisions ? revisions.runExclusive(purge) : purge());
        return res.status(200).json({ status: 'ok', cleared: ['content', 'assets', 'sessions'] });
      } catch (err) {
        routeLogger?.error('Error while cleaning VPS', { err });
        return res.status(500).json({ status: 'error' });
      }
    })
  );

  return router;
}
