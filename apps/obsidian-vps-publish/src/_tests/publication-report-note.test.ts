import { getTranslations } from '../i18n';
import {
  buildReportNote,
  isPublicationReportNote,
  reportNoteName,
} from '../lib/utils/publication-report-note';

jest.mock('obsidian', () => ({ getLanguage: () => 'en', moment: { locale: () => 'en' } }), {
  virtual: true,
});

const { t } = getTranslations({} as never, { locale: 'en' } as never);

describe('publication report note', () => {
  it('is recognised by its property, or by its name in the report folder', () => {
    const marked = { vaultPath: 'x.md', frontmatter: { flat: { obsidianVpsPublishReport: true } } };

    const report = `Reports/${reportNoteName(new Date(2026, 11, 24, 1, 2, 3))}`;

    expect(isPublicationReportNote({ vaultPath: report }, '/Reports/')).toBe(true);
    // A published folder chosen for the reports keeps its pages.
    expect(isPublicationReportNote({ vaultPath: 'Reports/x.md' }, 'Reports')).toBe(false);
    expect(isPublicationReportNote(marked, '')).toBe(true);
    expect(isPublicationReportNote({ vaultPath: 'Reports-old/x.md' }, 'Reports')).toBe(false);
    expect(isPublicationReportNote({ vaultPath: 'x.md' }, '')).toBe(false);
  });

  it('lists what went wrong without creating links in the vault', () => {
    const note = buildReportNote(
      {
        date: new Date(2026, 11, 24, 1, 2, 3),
        vpsName: 'site',
        rejected: [{ assetName: 'a.png', message: 'refused' }],
        missing: [{ fileName: 'b.png', notePath: 'n.md' }],
        ignored: ['Private/[[p]].md'],
        brokenLinks: { count: 3, items: [{ page: '/a', target: 'Gone' }] },
        warnings: ['cache'],
        finalizationTimings: { rendering_html: 1500 },
      },
      t
    );

    expect(note.startsWith('---\nobsidianVpsPublishReport: true\n---\n')).toBe(true);
    expect(note).toContain('## Broken links, on the pages sent (3)');
    expect(note).toContain('- `/a` → `Gone`');
    expect(note).toContain('- `Private/[[p]].md`');
    expect(note).toContain('- `rendering_html` : 1.5 s');
    expect(note).toContain('- …');
  });

  it('says that a publication failed, with its error', () => {
    const note = buildReportNote(
      { date: new Date(), vpsName: 'site', error: 'boom', rejected: [], missing: [], ignored: [] },
      t
    );

    expect(note).toContain('The publication failed.');
    expect(note).toContain('- `boom`');
  });

  it('names one file per second', () => {
    expect(reportNoteName(new Date(2026, 11, 24, 1, 2, 3))).toBe(
      'Publication 2026-12-24 01-02-03.md'
    );
  });
});
