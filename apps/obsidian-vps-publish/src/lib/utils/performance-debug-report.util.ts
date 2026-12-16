import type { PublishingTraceData } from '../infra/publishing-trace.service';

export interface PerformanceDebugReport {
  /** Short text appended to the end-of-publication notice (top 3 steps). */
  noticeText: string;
  /** Full text for the console: every step, longest first, plus the metrics. */
  consoleText: string;
}

/**
 * Builds the performance debug report of a publication.
 * The notice disappears after a few seconds, so the same data is also
 * produced as a complete text that can be written to the console.
 */
export function buildPerformanceDebugReport(
  traceData: PublishingTraceData,
  eventLoopP95LagMs: number
): PerformanceDebugReport {
  const sortedSteps = [...traceData.steps].sort((a, b) => b.durationSec - a.durationSec);
  const total = `${traceData.totalDurationSec.toFixed(2)}s`;
  const lag = `${eventLoopP95LagMs.toFixed(0)}ms`;

  const topSteps = sortedSteps
    .slice(0, 3)
    .map((step) => `${step.name}: ${step.durationSec.toFixed(2)}s`)
    .join(', ');

  const noticeText = `\n\n\uD83D\uDD0D Performance Debug:\nTotal: ${total}\nTop steps: ${topSteps}\nEvent loop p95 lag: ${lag}`;

  const lines: string[] = [
    `PERFORMANCE DEBUG - run ${traceData.uploadRunId}`,
    `Total: ${total}`,
    `Event loop p95 lag: ${lag}`,
    'Steps (longest first):',
    ...sortedSteps.map((step) => `  ${step.name.padEnd(34)} ${step.durationSec.toFixed(2)}s`),
  ];

  if (traceData.metrics.length > 0) {
    lines.push('Metrics:');
    for (const metric of traceData.metrics) {
      lines.push(`  ${metric.name} = ${metric.value}`);
    }
  }

  return { noticeText, consoleText: lines.join('\n') };
}
