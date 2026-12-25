import { CancellationError } from '@core-domain';

import { MassDeleteRefusedError } from '../services/session-api.client';

/**
 * Finishes a session. When the server refuses to remove a large share of the site, asks the
 * publisher and finishes again; a refusal cancels the publication instead of failing it.
 */
export async function finishWithMassDeleteConfirmation<T>(
  finish: (allowMassDelete?: boolean) => Promise<T>,
  confirm: (serverMessage: string) => Promise<boolean>
): Promise<T> {
  try {
    return await finish();
  } catch (error) {
    if (!(error instanceof MassDeleteRefusedError)) throw error;
    if (!(await confirm(error.message))) throw new CancellationError();
    return finish(true);
  }
}
