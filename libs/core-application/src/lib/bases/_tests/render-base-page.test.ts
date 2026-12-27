import type { BasePageView } from '@core-domain/entities/base-view';

import { renderBasePage } from '../render-base-page';

function page(value: string, href?: string): string {
  const view: BasePageView = {
    name: value,
    columns: [value],
    rows: [[[[{ text: value, href }]]]],
  };
  return renderBasePage([view]);
}

const decode = (html: string): string =>
  html.replace(/&#(\d+);/g, (_match, code: string) => String.fromCharCode(Number(code)));

describe('renderBasePage', () => {
  it.each([
    '[[Note]]',
    '![[image.png]]',
    '`= this.file.name`',
    '```dataview\nLIST\n```',
    '%%commentaire%%',
    '^bloc',
    '<script>alert(1)</script>',
    'a|b',
    '**gras** _x_ [l](u) https://example.com',
  ])('keeps %j as inert text (FR-015 to FR-017)', (value) => {
    const content = page(value);

    expect(content).not.toMatch(/\[|\]|`|%|\^|<script|\||\*\*|:\/\//);
    expect(decode(content)).toContain(value.replace(/\n/g, '<br>'));
  });

  it('writes no blank line inside a table', () => {
    const table = page('a\n\nb').match(/<table>[\s\S]*<\/table>/)?.[0] ?? '';

    expect(table).not.toBe('');
    expect(table).not.toMatch(/\n\s*\n/);
  });

  it('builds the only anchors itself, with an escaped href', () => {
    const content = page('<a href="x">', 'Dossier/L\'été & "co".md');

    expect(content.match(/<a /g)).toHaveLength(1);
    expect(content).toContain(
      '<a class="wikilink" href="Dossier/L&#39;été &amp; &quot;co&quot;.md">'
    );
  });

  it('shows a dash for a group without a value', () => {
    const content = renderBasePage([
      { name: 'V', columns: ['c'], rows: [], groups: [{ key: [], rows: [[[]]] }] },
    ]);

    expect(content).toContain('### —');
  });

  it('keeps the headers of a view without rows', () => {
    const content = renderBasePage([{ name: 'V', columns: ['Nom'], rows: [] }]);

    expect(content).toContain('<th>Nom</th>');
  });
});
