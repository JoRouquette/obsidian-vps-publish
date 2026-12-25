import { ProgressStepId, ProgressStepStatus } from '@core-domain/entities/progress-step';

import { StepProgressManagerAdapter } from '../lib/infra/step-progress-manager.adapter';
import { skipUnstartedStep } from '../lib/utils/skip-unstarted-step.util';

describe('skipUnstartedStep', () => {
  it('skips a step that was never started, as for a publication without attachment', () => {
    const info = jest.fn();
    const manager = new StepProgressManagerAdapter(
      { updateProgress: jest.fn() } as any,
      { info, success: jest.fn(), error: jest.fn() } as any,
      {
        getStartMessage: () => 'Uploading attachments',
        getSuccessMessage: () => undefined,
        getErrorMessage: () => undefined,
      }
    );

    expect(() =>
      skipUnstartedStep(manager, ProgressStepId.UPLOAD_ASSETS, 'Upload', 'Nothing to upload')
    ).not.toThrow();
    expect(manager.getStep(ProgressStepId.UPLOAD_ASSETS)?.toJSON()).toMatchObject({
      status: ProgressStepStatus.SKIPPED,
    });
    // Nothing is uploaded: the start of an upload is not announced.
    expect(info).not.toHaveBeenCalled();
  });
});
