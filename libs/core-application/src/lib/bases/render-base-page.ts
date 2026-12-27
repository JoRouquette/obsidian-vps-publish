import type { BasePageCell, BasePageView } from '@core-domain/entities/base-view';

const ASCII_PUNCTUATION = /[!-/:-@[-`{-~]/g;
const ATTRIBUTE_UNSAFE = /[&<>"'`%[\]]/g;
const NAMED_ENTITIES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
};

const numericEntity = (char: string): string => `&#${char.charCodeAt(0)};`;

/** Aucun caractère d'une valeur ne peut être lu comme du Markdown, du HTML ou un lien. */
const encodeText = (value: string): string =>
  value.replace(ASCII_PUNCTUATION, numericEntity).replace(/\r\n?|\n/g, '<br>');

const encodeAttribute = (value: string): string =>
  value.replace(ATTRIBUTE_UNSAFE, (char) => NAMED_ENTITIES[char] ?? numericEntity(char));

const encodeHeading = (value: string): string => encodeText(value.replace(/[\r\n]+/g, ' '));

function renderCell(cell: BasePageCell): string {
  return cell
    .map((item) =>
      item
        .map((segment) =>
          segment.href
            ? `<a class="wikilink" href="${encodeAttribute(segment.href)}">${encodeText(segment.text)}</a>`
            : encodeText(segment.text)
        )
        .join('')
    )
    .join(', ');
}

/** Un bloc HTML sans ligne vide, que Markdown laisse tel quel. */
function renderTable(columns: string[], rows: BasePageCell[][]): string {
  const header = columns.map((column) => `<th>${encodeText(column)}</th>`).join('');
  const body = rows.map(
    (row) => `<tr>${row.map((cell) => `<td>${renderCell(cell)}</td>`).join('')}</tr>`
  );
  return [
    '<table>',
    `<thead><tr>${header}</tr></thead>`,
    '<tbody>',
    ...body,
    '</tbody>',
    '</table>',
  ].join('\n');
}

export function renderBasePage(views: BasePageView[]): string {
  const blocks = views.flatMap((view) => {
    const title = `## ${encodeHeading(view.name)}`;
    if (!view.groups) return [title, renderTable(view.columns, view.rows)];
    if (view.groups.length === 0) return [title, renderTable(view.columns, [])];
    return [
      title,
      ...view.groups.flatMap((group) => [
        `### ${renderCell(group.key).replace(/<br>/g, ' ') || '—'}`,
        renderTable(view.columns, group.rows),
      ]),
    ];
  });
  return `${blocks.join('\n\n')}\n`;
}
