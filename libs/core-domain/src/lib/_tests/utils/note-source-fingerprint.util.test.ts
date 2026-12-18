import { buildNoteSourceFingerprintInput } from '../../utils/note-source-fingerprint.util';

const fm = (flat: Record<string, unknown>, tags: string[] = []) => ({ flat, nested: {}, tags });

describe('buildNoteSourceFingerprintInput', () => {
  it('is stable when the frontmatter keys come in another order, at any depth', () => {
    const a = buildNoteSourceFingerprintInput(
      'body',
      fm({ a: 1, b: { x: 1, y: [{ p: 1, q: 2 }] } })
    );
    const b = buildNoteSourceFingerprintInput(
      'body',
      fm({ b: { y: [{ q: 2, p: 1 }], x: 1 }, a: 1 })
    );

    expect(a).toBe(b);
  });

  it('changes when only the frontmatter changes', () => {
    const before = buildNoteSourceFingerprintInput('body', fm({ statut: 'brouillon' }));
    const after = buildNoteSourceFingerprintInput('body', fm({ statut: 'publié' }));

    expect(after).not.toBe(before);
  });

  it('changes when only the tags change', () => {
    expect(buildNoteSourceFingerprintInput('body', fm({}, ['a']))).not.toBe(
      buildNoteSourceFingerprintInput('body', fm({}, ['b']))
    );
  });

  it('changes when only the content changes, and keeps its line endings', () => {
    expect(buildNoteSourceFingerprintInput('a\r\nb', fm({}))).not.toBe(
      buildNoteSourceFingerprintInput('a\nb', fm({}))
    );
  });

  it('does not let the content spill into the frontmatter part', () => {
    expect(buildNoteSourceFingerprintInput('x","frontmatter":{"flat":{}', fm({}))).not.toBe(
      buildNoteSourceFingerprintInput('x', fm({}))
    );
  });

  it('gives the same input before and after a JSON round trip', () => {
    const frontmatter = fm(
      { date: new Date('2026-01-02T03:04:05.000Z'), n: 1, skip: undefined, l: [1, 'a'] },
      ['t']
    );
    const sent = JSON.parse(JSON.stringify(frontmatter));

    expect(buildNoteSourceFingerprintInput('body', frontmatter)).toBe(
      buildNoteSourceFingerprintInput('body', sent)
    );
  });

  it('tolerates a missing frontmatter', () => {
    expect(() => buildNoteSourceFingerprintInput('body', undefined)).not.toThrow();
    expect(buildNoteSourceFingerprintInput('body', undefined)).toBe(
      buildNoteSourceFingerprintInput('body', fm({}))
    );
  });
});
