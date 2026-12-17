import type { PublishingTraceData } from '../infra/publishing-trace.service';
import type { ResentNoteInfo } from './filter-unchanged-notes.util';
import { type DataviewNoteTiming, shortHash } from './resent-notes-diagnostic.util';

const SLOWEST_NOTES_LIMIT = 10;
const RESENT_NOTES_LIMIT = 20;

export interface PerformanceDebugReport {
  /** Short text appended to the end-of-publication notice (top 3 steps). */
  noticeText: string;
  /** Full text for the console: every step, longest first, plus the metrics. */
  consoleText: string;
}

/** Duration of one sub-step (span) recorded inside a step, e.g. the content pipeline. */
export interface PerformanceSpanSummary {
  name: string;
  durationMs: number;
  counters?: Record<string, number>;
}

export interface PerformanceDebugReportOptions {
  /** Real elapsed time of the publication. The steps overlap, so their sum is not the real duration. */
  wallClockMs?: number;
  /** Sub-steps to list in the console report. */
  spans?: PerformanceSpanSummary[];
  /** Dataview time of each note that has blocks. The report keeps the slowest ones. */
  slowestDataviewNotes?: DataviewNoteTiming[];
  /** Notes sent again although the pipeline did not change. */
  resentNotes?: ResentNoteInfo[];
}
function formatSeconds(durationMs: number): string {
  return `${(durationMs / 1000).toFixed(2)}s`;
}

function formatCounters(counters?: Record<string, number>): string {
  if (!counters) {
    return '';
  }
  const entries = Object.entries(counters);
  if (entries.length === 0) {
    return '';
  }
  return `  ${entries.map(([key, value]) => `${key}=${value}`).join(', ')}`;
}

/**
 * Builds the performance debug report of a publication.
 * The notice disappears after a few seconds, so the same data is also
 * produced as a complete text that can be written to the console.
 */
export function buildPerformanceDebugReport(
  traceData: PublishingTraceData,
  eventLoopP95LagMs: number,
  options: PerformanceDebugReportOptions = {}
): PerformanceDebugReport {
  const sortedSteps = [...traceData.steps].sort((a, b) => b.durationSec - a.durationSec);
  const sumOfSteps = `${traceData.totalDurationSec.toFixed(2)}s`;
  const hasWallClock = options.wallClockMs !== undefined;
  const total = hasWallClock ? formatSeconds(options.wallClockMs as number) : sumOfSteps;
  const lag = `${eventLoopP95LagMs.toFixed(0)}ms`;

  const topSteps = sortedSteps
    .slice(0, 3)
    .map((step) => `${step.name}: ${step.durationSec.toFixed(2)}s`)
    .join(', ');

  const noticeText = `\n\n\uD83D\uDD0D Performance Debug:\nTotal: ${total}\nTop steps: ${topSteps}\nEvent loop p95 lag: ${lag}`;

  const lines: string[] = [`PERFORMANCE DEBUG - run ${traceData.uploadRunId}`, `Total: ${total}`];

  if (hasWallClock) {
    lines.push(`Sum of steps (they overlap): ${sumOfSteps}`);
  }

  lines.push(
    `Event loop p95 lag: ${lag}`,
    'Steps (longest first):',
    ...sortedSteps.map((step) => `  ${step.name.padEnd(34)} ${step.durationSec.toFixed(2)}s`)
  );

  const spans = options.spans ?? [];
  if (spans.length > 0) {
    const sortedSpans = [...spans].sort((a, b) => b.durationMs - a.durationMs);
    lines.push('Sub-steps (longest first):');
    for (const span of sortedSpans) {
      lines.push(
        `  ${span.name.padEnd(42)} ${formatSeconds(span.durationMs)}${formatCounters(span.counters)}`
      );
    }
  }

  const dataviewNotes = options.slowestDataviewNotes ?? [];
  if (dataviewNotes.length > 0) {
    lines.push('Slowest Dataview notes (wall time, several notes run at once, longest first):');
    for (const entry of [...dataviewNotes]
      .sort((a, b) => b.durationMs - a.durationMs)
      .slice(0, SLOWEST_NOTES_LIMIT)) {
      lines.push(
        `  ${formatSeconds(entry.durationMs).padEnd(9)} blocks=${entry.blockCount}  ${entry.vaultPath}`
      );
    }
  }

  const resentNotes = options.resentNotes ?? [];
  if (resentNotes.length > 0) {
    const changed = resentNotes.filter((info) => info.reason === 'hash-changed').length;
    lines.push(
      `Re-sent notes: ${resentNotes.length} (hash-changed=${changed}, new=${resentNotes.length - changed})`,
      'Biggest re-sent notes (size, current hash, server hash):'
    );
    for (const info of [...resentNotes]
      .sort((a, b) => b.size - a.size)
      .slice(0, RESENT_NOTES_LIMIT)) {
      lines.push(
        `  ${String(info.size).padStart(8)}B  ${shortHash(info.currentHash)}  ${shortHash(info.existingHash)}  ${info.vaultPath}`
      );
    }
  }

  if (traceData.metrics.length > 0) {
    lines.push('Metrics:');
    for (const metric of traceData.metrics) {
      lines.push(`  ${metric.name} = ${metric.value}`);
    }
  }

  return { noticeText, consoleText: lines.join('\n') };
}
