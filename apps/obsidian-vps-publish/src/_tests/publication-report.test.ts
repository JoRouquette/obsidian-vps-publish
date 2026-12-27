import { buildPublicationReport } from '../lib/utils/publication-report';

const base = {
  notesSent: 2,
  notesDeleted: 1,
  attachments: 3,
  rejected: [],
  missing: [],
};

describe('buildPublicationReport', () => {
  it('reports a success with its counts', () => {
    const report = buildPublicationReport(base);

    expect(report.status).toBe('success');
    expect(report.problems).toEqual([]);
    expect(report.counts).toEqual({ notesSent: 2, notesDeleted: 1, attachments: 3 });
  });

  it('lists a rejected file, with the extension to use when its content does not match', () => {
    const report = buildPublicationReport({
      ...base,
      rejected: [
        {
          assetName: 'Tenebra2.png',
          message: 'Asset extension does not match its content type: image/jpeg',
        },
      ],
    });

    expect(report.status).toBe('issues');
    expect(report.counts.attachments).toBe(2);
    expect(report.problems).toEqual([
      { kind: 'extension-mismatch', fileName: 'Tenebra2.png', expectedExtension: 'jpg' },
    ]);
  });

  it('keeps the server message of any other rejection, once per file', () => {
    const rejection = { assetName: 'a.pdf', message: 'Asset size exceeds maximum' };
    const report = buildPublicationReport({ ...base, rejected: [rejection, rejection] });

    expect(report.problems).toEqual([
      { kind: 'rejected', fileName: 'a.pdf', detail: 'Asset size exceeds maximum' },
    ]);
  });

  it('lists the files that are missing from the vault', () => {
    const report = buildPublicationReport({
      ...base,
      missing: [{ fileName: 'map.png', notePath: 'Note.md' }],
    });

    expect(report.status).toBe('issues');
    expect(report.problems).toEqual([
      { kind: 'missing', fileName: 'map.png', notePath: 'Note.md' },
    ]);
  });

  it('keeps two files of the same name that are rejected for different reasons', () => {
    const report = buildPublicationReport({
      ...base,
      rejected: [
        { assetName: 'map.png', message: 'Asset size exceeds maximum' },
        { assetName: 'map.png', message: 'Virus scan failed' },
      ],
    });

    expect(report.problems).toHaveLength(2);
    expect(report.counts.attachments).toBe(1);
  });
});

describe('base warnings', () => {
  it('are carried apart from the problems', () => {
    const warnings = [{ fileName: 'pub/l.base', detail: 'skipped' }];

    const report = buildPublicationReport({
      notesSent: 1,
      notesDeleted: 0,
      attachments: 0,
      rejected: [],
      missing: [],
      baseWarnings: warnings,
    });

    expect(report).toMatchObject({ status: 'success', warnings });
  });
});
