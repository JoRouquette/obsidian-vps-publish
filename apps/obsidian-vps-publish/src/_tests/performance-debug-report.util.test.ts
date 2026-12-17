import type { PublishingTraceData } from '../lib/infra/publishing-trace.service';
import type { ResentNoteInfo } from '../lib/utils/filter-unchanged-notes.util';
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

  describe('with wall clock and spans', () => {
    const spans = [
      { name: 'content-pipeline.normalize-frontmatter', durationMs: 120 },
      {
        name: 'content-pipeline.dataview-blocks-process',
        durationMs: 41500,
        counters: { notesProcessed: 320 },
      },
      { name: 'content-pipeline.evaluate-ignore-rules', durationMs: 800 },
    ];

    it('uses the wall clock duration as the total of the notice', () => {
      const report = buildPerformanceDebugReport(traceData, 123.4, { wallClockMs: 20500 });

      expect(report.noticeText).toContain('Total: 20.50s');
      expect(report.noticeText).not.toContain('35.80s');
    });

    it('prints the wall clock total and the sum of the overlapping steps in the console', () => {
      const report = buildPerformanceDebugReport(traceData, 123.4, { wallClockMs: 20500 });

      expect(report.consoleText).toContain('Total: 20.50s');
      expect(report.consoleText).toContain('Sum of steps (they overlap): 35.80s');
    });

    it('keeps the sum as the only total when no wall clock is given', () => {
      const report = buildPerformanceDebugReport(traceData, 123.4);

      expect(report.consoleText).toContain('Total: 35.80s');
      expect(report.consoleText).not.toContain('Sum of steps');
    });

    it('lists the sub-steps longest first with their counters', () => {
      const report = buildPerformanceDebugReport(traceData, 123.4, { spans });

      const lines = report.consoleText.split('\n');
      const headerIndex = lines.findIndex((l) => l.startsWith('Sub-steps'));
      expect(headerIndex).toBeGreaterThan(-1);
      const subLines = lines.slice(headerIndex + 1, headerIndex + 4);
      expect(subLines[0]).toContain('content-pipeline.dataview-blocks-process');
      expect(subLines[0]).toContain('41.50s');
      expect(subLines[0]).toContain('notesProcessed=320');
      expect(subLines[1]).toContain('evaluate-ignore-rules');
      expect(subLines[2]).toContain('normalize-frontmatter');
    });

    it('does not print a sub-steps section without spans', () => {
      expect(buildPerformanceDebugReport(traceData, 10).consoleText).not.toContain('Sub-steps');
      expect(buildPerformanceDebugReport(traceData, 10, { spans: [] }).consoleText).not.toContain(
        'Sub-steps'
      );
    });

    it('does not mutate the spans order', () => {
      const before = spans.map((s) => s.name);
      buildPerformanceDebugReport(traceData, 10, { spans });
      expect(spans.map((s) => s.name)).toEqual(before);
    });
  });
  describe('Dataview and re-sent notes sections', () => {
    it('lists the slowest Dataview notes, longest first, limited to 10', () => {
      const slowestDataviewNotes = Array.from({ length: 12 }, (_, i) => ({
        vaultPath: `notes/n${i}.md`,
        blockCount: i + 1,
        durationMs: (i + 1) * 1000,
      }));

      const report = buildPerformanceDebugReport(traceData, 10, { slowestDataviewNotes });

      expect(report.consoleText).toContain('Slowest Dataview notes (wall time');
      expect(report.consoleText).toContain('notes/n11.md');
      expect(report.consoleText).toContain('12.00s');
      expect(report.consoleText).toContain('blocks=12');
      expect(report.consoleText.indexOf('notes/n11.md')).toBeLessThan(
        report.consoleText.indexOf('notes/n10.md')
      );
      expect(report.consoleText.match(/blocks=/g)).toHaveLength(10);
      expect(report.consoleText).not.toContain('notes/n1.md');
      expect(report.consoleText).not.toContain('notes/n0.md');
    });

    it('summarizes re-sent notes by reason and lists the 20 biggest', () => {
      const resentNotes: ResentNoteInfo[] = Array.from({ length: 25 }, (_, i) => ({
        vaultPath: `notes/r${i}.md`,
        reason: 'hash-changed' as const,
        size: (i + 1) * 100,
        currentHash: `cccccccc${i}`,
        existingHash: `eeeeeeee${i}`,
      }));
      resentNotes.push({ vaultPath: 'notes/new.md', reason: 'new', size: 1 });

      const report = buildPerformanceDebugReport(traceData, 10, { resentNotes });

      expect(report.consoleText).toContain('Re-sent notes: 26 (hash-changed=25, new=1)');
      expect(report.consoleText).toContain('notes/r24.md');
      expect(report.consoleText).toMatch(/cccccccc {2}eeeeeeee {2}notes\/r24\.md/);
      expect(report.consoleText.match(/notes\/r\d+\.md/g)).toHaveLength(20);
      expect(report.consoleText.indexOf('notes/r24.md')).toBeLessThan(
        report.consoleText.indexOf('notes/r23.md')
      );
      expect(report.consoleText).not.toContain('notes/r4.md');
    });

    it('adds nothing when no diagnostic data is given', () => {
      const report = buildPerformanceDebugReport(traceData, 10);

      expect(report.consoleText).not.toContain('Slowest Dataview notes');
      expect(report.consoleText).not.toContain('Re-sent notes');
    });
  });
});
