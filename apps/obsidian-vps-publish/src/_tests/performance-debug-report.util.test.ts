import type { PublishingTraceData } from '../lib/infra/publishing-trace.service';
import { buildPerformanceDebugReport } from '../lib/utils/performance-debug-report.util';

describe('buildPerformanceDebugReport', () => {
  const traceData: PublishingTraceData = {
    uploadRunId: 'run-1',
    steps: [
      { name: '2-collect-notes', durationMs: 1500, durationSec: 1.5 },
      { name: '5-parse-content', durationMs: 4200, durationSec: 4.2 },
      { name: '9-upload', durationMs: 30000, durationSec: 30 },
      { name: '1-init', durationMs: 100, durationSec: 0.1 },
    ],
    metrics: [
      { name: 'notes_count', value: 320 },
      { name: 'dedup_duration_ms', value: 12.5 },
    ],
    totalDurationMs: 35800,
    totalDurationSec: 35.8,
  };

  it('keeps the notice text: total, top 3 steps, event loop p95', () => {
    const report = buildPerformanceDebugReport(traceData, 123.4);

    expect(report.noticeText).toBe(
      '\n\n\uD83D\uDD0D Performance Debug:\nTotal: 35.80s\n' +
        'Top steps: 9-upload: 30.00s, 5-parse-content: 4.20s, 2-collect-notes: 1.50s\n' +
        'Event loop p95 lag: 123ms'
    );
  });

  it('lists every step, longest first, in the console text', () => {
    const report = buildPerformanceDebugReport(traceData, 123.4);

    const lines = report.consoleText.split('\n');
    const stepLines = lines.filter((l) => /^\s+\d+-/.test(l));
    expect(stepLines).toHaveLength(4);
    expect(stepLines[0]).toContain('9-upload');
    expect(stepLines[0]).toContain('30.00s');
    expect(stepLines[3]).toContain('1-init');
    expect(report.consoleText).toContain('2-collect-notes');
    expect(report.consoleText).toContain('5-parse-content');
  });

  it('includes the run id, the total, the event loop lag and the metrics', () => {
    const report = buildPerformanceDebugReport(traceData, 123.4);

    expect(report.consoleText).toContain('run-1');
    expect(report.consoleText).toContain('35.80s');
    expect(report.consoleText).toContain('p95');
    expect(report.consoleText).toContain('123ms');
    expect(report.consoleText).toContain('notes_count');
    expect(report.consoleText).toContain('320');
    expect(report.consoleText).toContain('dedup_duration_ms');
  });

  it('does not mutate the trace data order', () => {
    const before = traceData.steps.map((s) => s.name);
    buildPerformanceDebugReport(traceData, 10);
    expect(traceData.steps.map((s) => s.name)).toEqual(before);
  });

  it('handles an empty trace', () => {
    const report = buildPerformanceDebugReport(
      { uploadRunId: 'r', steps: [], metrics: [], totalDurationMs: 0, totalDurationSec: 0 },
      0
    );
    expect(report.noticeText).toContain('Total: 0.00s');
    expect(report.consoleText).toContain('r');
  });
});
