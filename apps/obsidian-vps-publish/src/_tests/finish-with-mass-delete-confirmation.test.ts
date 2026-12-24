import { CancellationError } from '@core-domain';

import { MassDeleteBlockedError } from '../lib/services/session-api.client';
import { finishWithMassDeleteConfirmation } from '../lib/utils/finish-with-mass-delete-confirmation';

jest.mock('obsidian', () => ({ getLanguage: () => 'en', moment: { locale: () => 'en' } }), {
  virtual: true,
});

describe('finish with mass deletion confirmation', () => {
  const blocked = () =>
    jest
      .fn<Promise<string>, [boolean?]>()
      .mockRejectedValueOnce(new MassDeleteBlockedError('3 of 4'))
      .mockResolvedValueOnce('done');

  it('finishes again with the confirmation', async () => {
    const finish = blocked();

    await expect(finishWithMassDeleteConfirmation(finish, async () => true)).resolves.toBe('done');

    expect(finish).toHaveBeenLastCalledWith(true);
  });

  it('cancels, without a second finish, when the publisher refuses', async () => {
    const finish = blocked();

    await expect(finishWithMassDeleteConfirmation(finish, async () => false)).rejects.toThrow(
      CancellationError
    );

    expect(finish).toHaveBeenCalledTimes(1);
  });

  it('lets any other failure through without asking', async () => {
    const confirm = jest.fn();

    await expect(
      finishWithMassDeleteConfirmation(() => Promise.reject(new Error('boom')), confirm)
    ).rejects.toThrow('boom');

    expect(confirm).not.toHaveBeenCalled();
  });
});
