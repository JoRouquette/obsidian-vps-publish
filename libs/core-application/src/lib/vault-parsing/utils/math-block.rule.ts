import type MarkdownIt from 'markdown-it';

type BlockState = MarkdownIt.StateBlock;

function hasTrimmedContent(value: string): boolean {
  return value.trim().length > 0;
}

function mathBlock(state: BlockState, start: number, end: number, silent: boolean): boolean {
  let pos = state.bMarks[start] + state.tShift[start];
  let max = state.eMarks[start];

  if (pos + 2 > max || state.src.slice(pos, pos + 2) !== '$$') {
    return false;
  }

  pos += 2;
  let firstLine = state.src.slice(pos, max);
  let lastLine = '';
  let next = start;
  let found = false;

  if (silent) {
    return true;
  }

  const firstLineTrimmed = firstLine.trim();
  if (firstLineTrimmed.endsWith('$$')) {
    firstLine = firstLineTrimmed.slice(0, -2);
    found = true;
  }

  while (!found) {
    next += 1;

    if (next >= end) {
      break;
    }

    pos = state.bMarks[next] + state.tShift[next];
    max = state.eMarks[next];

    if (pos < max && state.tShift[next] < state.blkIndent) {
      break;
    }

    if (state.src.slice(pos, max).trim().endsWith('$$')) {
      const lastDelimiter = state.src.slice(0, max).lastIndexOf('$$');
      lastLine = state.src.slice(pos, lastDelimiter);
      found = true;
    }
  }

  state.line = next + 1;

  const token = state.push('math_block', 'math', 0);
  token.block = true;
  const firstLineContent = hasTrimmedContent(firstLine) ? `${firstLine}\n` : '';
  const lastLineContent = hasTrimmedContent(lastLine) ? lastLine : '';
  token.content =
    firstLineContent + state.getLines(start + 1, next, state.tShift[start], true) + lastLineContent;
  token.map = [start, state.line];
  token.markup = '$$';

  return true;
}

/**
 * The `$$` block rule, shared by the site renderer and by the `^no-publishing` removal:
 * both must agree on where a math block ends.
 */
export function registerMathBlockRule(md: MarkdownIt): void {
  md.block.ruler.after('blockquote', 'math_block', mathBlock, {
    alt: ['paragraph', 'reference', 'blockquote', 'list'],
  });
}
