import { registerMathBlockRule } from '@core-application';
import type { KatexOptions } from 'katex';
import katex from 'katex';
import type MarkdownIt from 'markdown-it';

type InlineState = MarkdownIt.StateInline;

function isValidDollarDelimiter(
  state: InlineState,
  pos: number
): {
  canOpen: boolean;
  canClose: boolean;
} {
  const prevChar = readCodePoint(state.src, pos - 1);
  const nextChar = pos + 1 <= state.posMax ? readCodePoint(state.src, pos + 1) : -1;

  let canOpen = true;
  let canClose = true;

  if (prevChar === 0x20 || prevChar === 0x09 || (nextChar >= 0x30 && nextChar <= 0x39)) {
    canClose = false;
  }

  if (nextChar === 0x20 || nextChar === 0x09) {
    canOpen = false;
  }

  return { canOpen, canClose };
}

function readCodePoint(value: string, index: number): number {
  if (index < 0) {
    return -1;
  }

  return value.codePointAt(index) ?? -1;
}

function appendPendingDollar(
  state: InlineState,
  silent: boolean,
  pending: string,
  nextPos: number
) {
  if (!silent) {
    state.pending += pending;
  }

  state.pos = nextPos;
  return true;
}

function findClosingInlineDollar(state: InlineState, start: number): number {
  let match = start;

  while ((match = state.src.indexOf('$', match)) !== -1) {
    let backslashPos = match - 1;
    while (state.src[backslashPos] === '\\') {
      backslashPos -= 1;
    }

    // Odd number of backslashes means the delimiter is not escaped.
    if ((match - backslashPos) % 2 === 1) {
      return match;
    }

    match += 1;
  }

  return -1;
}

function mathInline(state: InlineState, silent: boolean): boolean {
  if (state.src[state.pos] !== '$') {
    return false;
  }

  const delimiter = isValidDollarDelimiter(state, state.pos);
  if (!delimiter.canOpen) {
    return appendPendingDollar(state, silent, '$', state.pos + 1);
  }

  const start = state.pos + 1;
  const match = findClosingInlineDollar(state, start);

  if (match === -1) {
    return appendPendingDollar(state, silent, '$', start);
  }

  if (match - start === 0) {
    return appendPendingDollar(state, silent, '$$', start + 1);
  }

  const closingDelimiter = isValidDollarDelimiter(state, match);
  if (!closingDelimiter.canClose) {
    return appendPendingDollar(state, silent, '$', start);
  }

  if (!silent) {
    const token = state.push('math_inline', 'math', 0);
    token.markup = '$';
    token.content = state.src.slice(start, match);
  }

  state.pos = match + 1;
  return true;
}

function renderMath(content: string, displayMode: boolean, options: KatexOptions): string {
  return (
    katex.renderToString(content, {
      throwOnError: false,
      trust: false,
      output: 'htmlAndMathml',
      ...options,
      displayMode,
    }) + (displayMode ? '\n' : '')
  );
}

export function registerKatexRenderer(md: MarkdownIt, options: KatexOptions = {}): void {
  md.inline.ruler.after('escape', 'math_inline', mathInline);
  registerMathBlockRule(md);

  md.renderer.rules['math_inline'] = (tokens, idx) =>
    renderMath(tokens[idx].content, false, options);

  md.renderer.rules['math_block'] = (tokens, idx) => renderMath(tokens[idx].content, true, options);
}
