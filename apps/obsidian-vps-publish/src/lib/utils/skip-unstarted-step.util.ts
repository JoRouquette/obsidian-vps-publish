import { type ProgressStepId } from '@core-domain/entities/progress-step';
import { type StepProgressManagerPort } from '@core-domain/ports/step-progress-manager-port';

/** Skips a step that has nothing to do: the manager only skips a step that was started. */
export function skipUnstartedStep(
  manager: StepProgressManagerPort,
  stepId: ProgressStepId,
  label: string,
  reason: string
): void {
  manager.startStep(stepId, label, 0, { silent: true });
  manager.skipStep(stepId, reason);
}
