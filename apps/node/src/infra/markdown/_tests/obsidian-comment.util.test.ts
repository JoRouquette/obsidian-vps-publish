import { stripObsidianComments } from '../obsidian-comment.util';

describe('stripObsidianComments', () => {
  it('removes an inline comment', () => {
    expect(stripObsidianComments('before %%hidden%% after')).toBe('before  after');
  });

  it('removes a multi-line comment', () => {
    const input = 'a\n%%\nsecret\n![[img.png]]\n[[Link]]\n%%\nb';
    expect(stripObsidianComments(input)).toBe('a\n\nb');
  });

  it('removes several comments independently', () => {
    expect(stripObsidianComments('1 %%a%% 2 %%b%% 3')).toBe('1  2  3');
  });

  it('keeps %% inside a fenced code block', () => {
    const input = '```\n%%not a comment%%\n```\ntext %%gone%%';
    expect(stripObsidianComments(input)).toBe('```\n%%not a comment%%\n```\ntext ');
  });

  it('keeps %% inside inline code', () => {
    expect(stripObsidianComments('use `%%x%%` here %%gone%%')).toBe('use `%%x%%` here ');
  });

  it('keeps a fenced block closed by a CRLF line, then removes the comment after it', () => {
    const input = '```\r\ncode %%kept%%\r\n```\r\ntext %%gone%% end';
    expect(stripObsidianComments(input)).toBe('```\r\ncode %%kept%%\r\n```\r\ntext  end');
  });

  it('removes a multi-line comment written with CRLF', () => {
    expect(stripObsidianComments('a\r\n%%\r\nsecret\r\n%%\r\nb')).toBe('a\r\n\r\nb');
  });

  it('does not let inline code run past a CRLF blank line', () => {
    const input = 'open ` never closed\r\n\r\nnext ` and %%gone%% end';
    expect(stripObsidianComments(input)).toBe('open ` never closed\r\n\r\nnext ` and  end');
  });

  it('stays linear on many unclosed backtick runs of different lengths', () => {
    const input = Array.from({ length: 4000 }, (_, i) => '`'.repeat((i % 7) + 1) + 'x').join(' ');
    const started = Date.now();
    stripObsidianComments(input);
    expect(Date.now() - started).toBeLessThan(1000);
  });

  it('stays fast on a large paragraph of unclosed backtick runs', () => {
    const input = '`x '.repeat(150000);
    const started = Date.now();
    stripObsidianComments(input + '%% c %%');
    expect(Date.now() - started).toBeLessThan(1500);
  });
  it('does not close inline code on the start of a longer backtick run', () => {
    const input = 'a ` stray\n%%x%%\n```js\ncode\n```';
    expect(stripObsidianComments(input)).toBe('a ` stray\n\n```js\ncode\n```');
  });

  it('does not treat a backtick line with a backtick in its info string as a fence', () => {
    const input = '```code``` then\n\n%% secret %%\nafter';
    expect(stripObsidianComments(input)).toBe('```code``` then\n\n\nafter');
  });

  it('leaves an unclosed %% untouched', () => {
    expect(stripObsidianComments('a %% never closed')).toBe('a %% never closed');
  });

  it('returns content without comments unchanged', () => {
    expect(stripObsidianComments('plain **text**')).toBe('plain **text**');
    expect(stripObsidianComments('')).toBe('');
  });
});
