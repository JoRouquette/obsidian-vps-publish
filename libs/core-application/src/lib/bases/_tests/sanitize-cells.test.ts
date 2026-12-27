import type { BaseCell } from '@core-domain/entities/base-view';
import type { SanitizationRules } from '@core-domain/entities/sanitization-rules';

import { sanitizeBaseView } from '../sanitize-cells';
import { link, list, PRIVATE, publishedPaths, resolveLink, text, view } from './base-view.fixtures';

const options = {
  publishedPaths,
  resolveLink,
  excludedTags: [] as string[],
  cleanupRules: [] as SanitizationRules[],
};

function cellOf(cell: BaseCell, columnId = 'note.x', overrides: Partial<typeof options> = {}) {
  const input = view([columnId], { 'Public/A.md': [cell] });
  return sanitizeBaseView(input, { ...options, ...overrides }).view.rows[0][0];
}

describe('sanitizeBaseView', () => {
  it('keeps a link to a published note, labelled without its folder', () => {
    expect(cellOf(link('Public/Publiee'))).toEqual([
      [{ text: 'Publiee', href: 'Public/Publiee.md' }],
    ]);
  });

  it.each([
    ['unpublished', link(PRIVATE)],
    ['unpublished with an alias', link(PRIVATE, `alias ${PRIVATE}`)],
    ['missing', link('Absente', PRIVATE)],
    ['inside free text', text(`[[${PRIVATE}|${PRIVATE} alias]]`)],
    ['embedded', text(`![[${PRIVATE}]]`)],
    ['as a Markdown link', text(`[${PRIVATE}](${PRIVATE}.md)`)],
  ])('empties a link to a note %s, label included (FR-012)', (_case, cell) => {
    expect(cellOf(cell)).toEqual([]);
  });

  it('removes only the private items of a list', () => {
    expect(cellOf(list(link(PRIVATE), text('garde')))).toEqual([[{ text: 'garde' }]]);
  });

  it('turns an ambiguous link into plain text (FR-018)', () => {
    expect(cellOf(link('Homonyme'))).toEqual([[{ text: 'Homonyme' }]]);
  });

  it('removes comments, closed or not (FR-014)', () => {
    expect(cellOf(text(`avant %%${PRIVATE}%% après`))).toEqual([[{ text: 'avant  après' }]]);
    expect(cellOf(text(`avant %%${PRIVATE}`))).toEqual([[{ text: 'avant ' }]]);
  });

  it.each(['file.tags', 'note.tags'])('removes excluded tags from %s (FR-014)', (columnId) => {
    const cell = list(text('#Secret'), text('secret'), text('ok'));

    expect(cellOf(cell, columnId, { excludedTags: ['secret'] })).toEqual([[{ text: 'ok' }]]);
  });

  it('removes excluded tags written in free text', () => {
    expect(cellOf(text('a #secret b #secretaire'), 'note.x', { excludedTags: ['secret'] })).toEqual(
      [[{ text: 'a  b #secretaire' }]]
    );
  });

  it('removes embeds, images and HTML (FR-015)', () => {
    const cell = text(`![[photo.png]] ![x](y.png) <img src="${PRIVATE}.png">`);

    expect(JSON.stringify(cellOf(cell))).not.toMatch(/photo|y\.png|img|SECRET/);
  });

  it('applies the cleanup rules to each value', () => {
    const rules: SanitizationRules[] = [
      { id: 'r', name: 'r', regex: PRIVATE, replacement: '', isEnabled: true },
    ];

    expect(cellOf(text(`a${PRIVATE}b`), 'note.x', { cleanupRules: rules })).toEqual([
      [{ text: 'ab' }],
    ]);
  });

  it('empties a failed formula and reports it, without its message', () => {
    const input = view(['formula.f'], { 'Public/A.md': [{ kind: 'error' }] });

    const result = sanitizeBaseView(input, options);

    expect(result.view.rows[0][0]).toEqual([]);
    expect(result.hasErrorValue).toBe(true);
  });

  it('merges the groups whose keys are all hidden, so they cannot be told apart', () => {
    const input = view(['file.name'], {
      'Public/A.md': [text('A')],
      'Public/B.md': [text('B')],
    });

    const result = sanitizeBaseView(
      {
        ...input,
        groupProperty: 'note.ref',
        groups: [
          { key: link(PRIVATE), rowPaths: ['Public/A.md'] },
          { key: link('Absente'), rowPaths: ['Public/B.md'] },
        ],
      },
      options
    );

    expect(result.view.groups).toHaveLength(1);
    expect(result.view.groups?.[0].rows).toHaveLength(2);
    expect(JSON.stringify(result)).not.toContain(PRIVATE);
  });

  it('keeps the order of the view in a merged group, so the hidden keys do not show through', () => {
    const input = view(['file.name'], {
      'Public/A.md': [text('A')],
      'Public/B.md': [text('B')],
      'Public/C.md': [text('C')],
    });

    const result = sanitizeBaseView(
      {
        ...input,
        groupProperty: 'note.ref',
        groups: [
          { key: link(PRIVATE), rowPaths: ['Public/C.md'] },
          { key: { kind: 'empty' }, rowPaths: ['Public/A.md', 'Public/B.md'] },
        ],
      },
      options
    );

    expect(result.view.groups?.[0].rows).toEqual(result.view.rows);
  });
});

describe('sanitizeBaseView, doubtful values', () => {
  const tags = { excludedTags: ['secret'] };

  it.each([
    `voir [[${PRIVATE}|[brouillon] plan]]`,
    `voir [[Publiee|a [${PRIVATE}] c]]`,
    `[voir [1]](${PRIVATE}.md)`,
    `[plan](Prive (2026)/${PRIVATE}.md)`,
    `[plan](Prive%20(a(b))/${PRIVATE}.md)`,
    `[[${PRIVATE}`,
    `obsidian://open?vault=v&file=${PRIVATE}`,
    `<obsidian://open?file=${PRIVATE}>`,
    `file:///C:/vault/${PRIVATE}.md`,
    `voir C:\\vault\\${PRIVATE}.md`,
  ])('empties the whole value of %s', (value) => {
    expect(cellOf(text(value))).toEqual([]);
  });

  it.each([
    `[${PRIVATE}](obsidian://open?file=x)`,
    `[${PRIVATE}](file:///C:/x.md)`,
    `[${PRIVATE}](app://local/x.md)`,
    `[${PRIVATE}](C:/x.md)`,
    `[${PRIVATE}](<Dossier/${PRIVATE}.md>)`,
    `[Prive](Prive%20(2026)/${PRIVATE}.md)`,
  ])('removes the link %s, label included', (value) => {
    expect(JSON.stringify(cellOf(text(`a ${value} b`)))).toBe('[[{"text":"a  b"}]]');
  });

  it.each(['https://x.test/a_(b)', 'mailto:a@b.test'])('keeps the label of %s', (url) => {
    expect(cellOf(text(`[site](${url})`))).toEqual([[{ text: 'site' }]]);
  });

  it('cleans the alias of a link, and falls back to the name of the note', () => {
    expect(cellOf(link('Publiee', `x %%${PRIVATE}%%`))).toEqual([
      [{ text: 'x ', href: 'Public/Publiee.md' }],
    ]);
    expect(cellOf(link('Publiee', '#secret'), 'note.x', tags)).toEqual([
      [{ text: 'Publiee', href: 'Public/Publiee.md' }],
    ]);
  });

  it.each(['(#secret)', 'a,#secret', '**#secret**'])('removes the tag in %s', (value) => {
    expect(JSON.stringify(cellOf(text(value), 'note.x', tags))).not.toContain('secret');
  });

  it('keeps an anchor that looks like a tag', () => {
    expect(cellOf(text('page#secret'), 'note.x', tags)).toEqual([[{ text: 'page#secret' }]]);
  });

  it.each(['note.Tags', 'note.tags'])('splits the tags written as one string in %s', (column) => {
    expect(cellOf(text('perso, secret'), column, tags)).toEqual([[{ text: 'perso' }]]);
  });

  it('links a file of the vault by its path, whatever its namesakes', () => {
    const cell: BaseCell = { kind: 'link', target: 'Public/A.md', alias: 'A', exactPath: true };

    expect(cellOf(cell)).toEqual([[{ text: 'A', href: 'Public/A.md' }]]);
    expect(cellOf({ ...cell, target: `Prive/${PRIVATE}.md` })).toEqual([]);
  });

  it('cleans the names of the view and of its columns', () => {
    const input = view(['note.x'], { 'Public/A.md': [text('a')] });

    const result = sanitizeBaseView(
      {
        ...input,
        name: `Suivi %%${PRIVATE}%%`,
        columns: [{ id: 'note.x', name: `[[${PRIVATE}]]` }],
      },
      options
    );

    expect(result.view).toMatchObject({ name: 'Suivi ', columns: [''] });
  });
});

describe('sanitizeBaseView, images and local paths', () => {
  it.each([
    `![plan](Prive%20(2026)/${PRIVATE}.png)`,
    `![plan](Prive (2026)/${PRIVATE}.png)`,
    `![x](<Prive)/${PRIVATE}.png>)`,
    `/home/john/Vault/${PRIVATE}.md`,
    `voir /Users/john/Vault/${PRIVATE}.md`,
    `~/Vault/${PRIVATE}.md`,
    `vscode://file/home/john/${PRIVATE}.md`,
    `<a href="obsidian://open?file=x">${PRIVATE}</a>`,
    `<a href="Prive/x.md" class="internal-link">${PRIVATE}</a>`,
  ])('publishes nothing of %s', (value) => {
    expect(JSON.stringify(cellOf(text(value)))).not.toContain(PRIVATE);
  });

  it.each(['ghcr.io/org/app:latest', 'https://x.test/home/page', 'a/Users/b'])(
    'keeps %s',
    (value) => {
      expect(cellOf(text(value))).toEqual([[{ text: value }]]);
    }
  );
});

describe('sanitizeBaseView, file name column', () => {
  const name = (target: string, alias: string): BaseCell => ({
    kind: 'link',
    target,
    alias,
    exactPath: true,
  });

  it('never brings back a name that the cleanup removed', () => {
    const cell = name('Public/A.md', `#secret`);

    expect(cellOf(cell, 'file.name', { excludedTags: ['secret'] })).toEqual([]);
    expect(cellOf(name('Public/A.md', `%%${PRIVATE}%%`))).toEqual([]);
  });

  it.each(['Public/C#.md', 'Public/Quoi?.md'])('writes %s without a link', (path) => {
    const overrides = { publishedPaths: new Set([path]) };

    expect(cellOf(name(path, 'nom'), 'file.name', overrides)).toEqual([[{ text: 'nom' }]]);
  });
});

describe('sanitizeBaseView, edges of the local path detection', () => {
  it.each([`/mnt/c/Users/x/${PRIVATE}.md`, `vscode-insiders://file/x/${PRIVATE}.md`])(
    'publishes nothing of %s',
    (value) => {
      expect(cellOf(text(value))).toEqual([]);
    }
  );

  it.each(['GET /users/42', '<a href = "https://x.test">d</a>'])('keeps %s', (value) => {
    expect(cellOf(text(value))).not.toEqual([]);
  });
});
