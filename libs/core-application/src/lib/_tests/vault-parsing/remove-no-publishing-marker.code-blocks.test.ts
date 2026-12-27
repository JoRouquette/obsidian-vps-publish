import type { PublishableNote } from '@core-domain/entities/publishable-note';

import { RemoveNoPublishingMarkerService } from '../../vault-parsing/services/remove-no-publishing-marker.service';

describe('RemoveNoPublishingMarkerService — code block detection', () => {
  const run = (content: string): string =>
    new RemoveNoPublishingMarkerService().process([
      { noteId: 'note', content } as PublishableNote,
    ])[0].content;

  const secret = ['## Private', 'SECRET', '^no-publishing'];
  const note = (...before: string[]): string => [...before, '', ...secret].join('\n');

  it.each([
    ['inline code opening a line', note('```x``` intro')],
    ['unclosed backtick fence in a bullet item', note('- item', '', '  ```', '  code')],
    ['unclosed tilde fence in a bullet item', note('- item', '', '  ~~~', '  code')],
    ['unclosed fence in an ordered item', note('1. item', '', '   ```', '   code')],
    ['unclosed fence in a nested item', note('- a', '  - b', '', '    ```', '    code', '', 'out')],
    ['unclosed fence opening a bullet item', note('- ```', '  code')],
    ['fence markers inside an HTML block', note('<div>', '```', '</div>')],
    ['CRLF line endings', note('```x``` intro').replace(/\n/g, '\r\n')],
    ['a lone carriage return before the marker', note('a\rb', '```x``` intro')],
    ['a fence closed after a lone carriage return', note('```\ncode\r```')],
    ['lone carriage return between the text and the marker', '## Private\nSECRET\r^no-publishing'],
    ['lone carriage returns as the only line breaks', '## Private\rSECRET\r^no-publishing'],
    ['a lone fence line inside a math block', note('$$', '```', '$$')],
  ])('removes the marked section after %s', (_label, content) => {
    const result = run(content);

    expect(result).not.toContain('SECRET');
    expect(result).not.toContain('^no-publishing');
  });

  it.each([
    ['a backtick fence', ['```', '^no-publishing', '```']],
    ['a tilde fence', ['~~~', '^no-publishing', '~~~']],
    ['a fence in a list item', ['- item', '', '  ```', '  ^no-publishing', '  ```']],
    ['a fence in a quote', ['> ```', '> ^no-publishing', '> ```']],
    ['an indented code block', ['text', '', '    ^no-publishing']],
    ['an unclosed top-level fence', ['```', 'code', '^no-publishing']],
    ['a longer fence holding a shorter one', ['````', '```', '^no-publishing', '````']],
  ])('keeps a marker written inside %s', (_label, lines) => {
    const content = ['KEPT', '', ...lines].join('\n');

    expect(run(content)).toBe(content);
  });

  // Inputs the line-based detection already got right: none of them may start publishing SECRET.
  it.each([
    ['a closing fence carrying an info string', note('```', 'code', '```js')],
    ['nested fences of the same length', note('```md', '```js', 'code', '```', '```')],
    ['an unindented close after a fence in a list', note('- item', '', '  ```', 'code', '```')],
    ['a fence opened inside an HTML comment', note('<!--', '```', '-->', '```')],
    ['a fence split by the end of an HTML block', note('<div>', '```', '', 'x', '```')],
    [
      'a rule inside a fence in an HTML block',
      '## P\nSECRET\n<div>\n```\n---\n```\n</div>\n^no-publishing',
    ],
    [
      'a heading inside a fence in a details element',
      '## P\nSECRET\n<details>\n```bash\n# install\n```\n</details>\n^no-publishing',
    ],
    [
      'a heading inside a fence in an HTML comment',
      '## P\nSECRET\n<!--\n```\n# old\n```\n-->\n^no-publishing',
    ],
    ['a fence opened on a bullet', '## P\nSECRET\n\n- ```\n  code\n  ^no-publishing'],
    ['inline code then a lone fence', '## P\nSECRET\n\n```x```\n# h\n```\n^no-publishing'],
    [
      'a rule in raw HTML after inline code',
      '## P\n```x``` y\nSECRET\n</div>\n---\n```\n^no-publishing',
    ],
    ['lone carriage returns before a fence', '## P\nSECRET\na\r\rb\n```\n# h\n```\n^no-publishing'],
    ['a heading inside a closed fence', '## P\nSECRET\n```bash\n# install\n```\n^no-publishing'],
    ['a rule inside a closed fence', '## P\nSECRET\n```\n---\n```\n^no-publishing'],
    ['a heading inside a math block', '## P\nSECRET\n$$\n# h\n$$\n^no-publishing'],
    ['a rule inside a math block', '## P\nSECRET\n$$\n---\n$$\n^no-publishing'],
    [
      'a heading fenced in HTML after inline code',
      '```x``` a\n\n## P\nSECRET\n<div>\n```\n# h\n```\n</div>\n^no-publishing',
    ],
  ])('keeps removing the marked section with %s', (_label, content) => {
    expect(run(content)).not.toContain('SECRET');
  });

  it.each([
    ['inline code', ['```x``` intro']],
    ['a fence left open in a list', ['- item', '', '  ```', '  code']],
  ])('keeps the public text around %s', (_label, before) => {
    const result = run(note(...before, '', '## Public', 'public text'));

    expect(result).toContain('public text');
    expect(result).toContain(before[0]);
    expect(result).not.toContain('SECRET');
  });

  it('keeps a marker written inside a fence closed by a lone carriage return', () => {
    const content = 'KEPT\r```\r^no-publishing\r```';

    expect(run(content)).toBe(content);
  });

  it('honours the marker after a closed fence', () => {
    const result = run(note('```', 'code', '```'));

    expect(result).toContain('code');
    expect(result).not.toContain('SECRET');
  });
});
