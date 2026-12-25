import { stripObsidianComments } from '@core-domain';

// Base cases live in libs/core-domain/src/lib/_tests/utils/obsidian-comment.util.test.ts.
// This file keeps the edge cases and the hostile-input timing checks.
describe('stripObsidianComments', () => {
  it('keeps a fenced block closed by a CRLF line, then removes the comment after it', () => {
    const input = '```\r\ncode %%kept%%\r\n```\r\ntext %%gone%% end';
    expect(stripObsidianComments(input)).toBe('```\r\ncode %%kept%%\r\n```\r\ntext  end');
  });

  it('does not let inline code run past a CRLF blank line', () => {
    const input = 'open ` never closed\r\n\r\nnext ` and %%gone%% end';
    expect(stripObsidianComments(input)).toBe('open ` never closed\r\n\r\nnext ` and  end');
  });

  it('stays linear on many unclosed backtick runs of different lengths', () => {
    const input = Array.from({ length: 4000 }, (_, i) => '`'.repeat((i % 7) + 1) + 'x').join(' ');
    const started = Date.now();
    stripObsidianComments(input);
    // Wide bound: it tells linear from quadratic (minutes), whatever the load of the machine.
    expect(Date.now() - started).toBeLessThan(10_000);
  });

  it('stays fast on a large paragraph of unclosed backtick runs', () => {
    const input = '`x '.repeat(150000);
    const started = Date.now();
    stripObsidianComments(input + '%% c %%');
    expect(Date.now() - started).toBeLessThan(10_000);
  });

  it('does not close inline code on the start of a longer backtick run', () => {
    const input = 'a ` stray\n%%x%%\n```js\ncode\n```';
    expect(stripObsidianComments(input)).toBe('a ` stray\n\n```js\ncode\n```');
  });

  it('does not treat a backtick line with a backtick in its info string as a fence', () => {
    const input = '```code``` then\n\n%% secret %%\nafter';
    expect(stripObsidianComments(input)).toBe('```code``` then\n\n\nafter');
  });
});
