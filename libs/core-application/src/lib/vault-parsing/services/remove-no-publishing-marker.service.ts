import type { LoggerPort } from '@core-domain';
import type { PublishableNote } from '@core-domain/entities/publishable-note';
import MarkdownIt from 'markdown-it';

import type { BaseService } from '../../common/base-service';
import { registerMathBlockRule } from '../utils/math-block.rule';

/**
 * Result type for delimiter detection to avoid ambiguity.
 * When index is 0, the type clarifies whether it's a header at line 0
 * or no delimiter found (start of document).
 */
type DelimiterResult = {
  /** Line index of the delimiter (or 0 for document start) */
  index: number;
  /** Type of delimiter found */
  type: 'hr' | 'header' | 'start';
};

type CodeLines = {
  /** Lines where a ^no-publishing marker is not honoured. */
  ignoredMarker: ReadonlySet<number>;
  /** Lines that can never delimit a marked section. */
  nonDelimiter: ReadonlySet<number>;
  /** Same, for a marker the renderer reads as code: the line by line scan is added. */
  disputedNonDelimiter: ReadonlySet<number>;
  /** Fenced lines according to the renderer. */
  rendererFenced: ReadonlySet<number>;
};

/**
 * Service to remove paragraphs marked with ^no-publishing block IDs.
 *
 * Specification:
 * - When a line contains `^no-publishing` marker (block ID)
 * - Remove: marker line + all content from the delimiter to the marker (inclusive)
 * - Delimiter priority:
 *   1. Horizontal rule (---, ***, ___) if present between header and marker
 *   2. Previous header (##, ###, etc.) if no horizontal rule
 *   3. Start of document if no header found
 *
 * Example with horizontal rule:
 * ```
 * ## Public Section
 * This will be published.
 * ---
 * This is private content.
 * ^no-publishing
 *
 * ## Another Public Section
 * ```
 * Result: Only content between `---` and marker is removed (not the header).
 *
 * Example without horizontal rule:
 * ```
 * ## Private Section
 * This is private content.
 * ^no-publishing
 * ```
 * Result: "Private Section" header + content + marker are removed.
 *
 * Example at document start (no delimiter):
 * ```
 * ^no-publishing
 *
 * ## First Header
 * Public content
 * ```
 * Result: Only the marker is removed.
 *
 * Example with header at document start:
 * ```
 * ## Private Header
 * ^no-publishing
 *
 * ## Public Header
 * ```
 * Result: Private header and marker are removed.
 *
 * Note: Excessive blank lines (3+ consecutive) are automatically reduced to 2
 * to maintain document cleanliness after removal.
 */
export class RemoveNoPublishingMarkerService implements BaseService {
  private readonly markerPattern = /^\s*\^no-publishing\s*$/i;
  private readonly headerPattern = /^ {0,3}(#{1,6})\s+(.+)$/;
  private readonly horizontalRulePattern = /^ {0,3}(?:[-*_]\s*){3,}$/;
  private readonly setextUnderlinePattern = /^ {0,3}(?:=+\s*|-+\s*)$/;
  private readonly fencedCodePattern = /^ {0,3}(`{3,}|~{3,})/;
  private readonly indentedCodePattern = /^(?: {4,}|\t+)/;
  private readonly markerPresencePattern = /\^no-publishing/i;
  private readonly lineBreakPattern = /\r\n|\r|\n/;
  // Only the block structure is read, with the math rule of the site renderer. Its footnote rule
  // is not registered.
  private readonly markdown = new MarkdownIt({ html: true });

  constructor(private readonly logger?: LoggerPort) {
    registerMathBlockRule(this.markdown);
    this.markdown.core.ruler.disable(['inline']);
  }

  process(notes: PublishableNote[]): PublishableNote[] {
    return notes.map((note) => {
      const processed = this.processContent(note.content, note.noteId);

      if (processed !== note.content) {
        this.logger?.debug('Removed ^no-publishing sections', {
          noteId: note.noteId,
          originalLength: note.content.length,
          processedLength: processed.length,
        });
      }

      return {
        ...note,
        content: processed,
      };
    });
  }

  private processContent(content: string, noteId: string): string {
    if (!this.markerPresencePattern.test(content)) {
      return content;
    }

    const eol = this.detectLineEnding(content);
    // The renderer also ends a line on a lone `\r`.
    const lines = content.split(this.lineBreakPattern);
    const codeLines = this.findCodeLines(lines);
    const toRemove: Array<{ start: number; end: number }> = [];

    // Find all ^no-publishing markers
    for (let i = 0; i < lines.length; i++) {
      if (!codeLines.ignoredMarker.has(i) && this.markerPattern.test(lines[i])) {
        // Find the delimiter (horizontal rule or header)
        const delimiter = this.findDelimiter(
          lines,
          codeLines.rendererFenced.has(i) ? codeLines.disputedNonDelimiter : codeLines.nonDelimiter,
          i
        );

        // Mark range for removal: from delimiter (or start) to marker (inclusive)
        toRemove.push({
          start: delimiter.index,
          end: i,
        });

        this.logger?.debug('Found ^no-publishing marker', {
          noteId,
          markerLine: i,
          delimiterLine: delimiter.index,
          delimiterType: delimiter.type,
        });
      }
    }

    // If no markers found, return original
    if (toRemove.length === 0) {
      return content;
    }

    const mergedRanges = this.mergeRanges(toRemove);

    // Build result by excluding marked ranges
    const result: string[] = [];
    let currentIndex = 0;

    for (const range of mergedRanges) {
      // Add lines before this removal range
      if (currentIndex < range.start) {
        result.push(...lines.slice(currentIndex, range.start));
      }
      // Skip the removal range
      currentIndex = range.end + 1;
    }

    // Add remaining lines after last removal
    if (currentIndex < lines.length) {
      result.push(...lines.slice(currentIndex));
    }

    const cleanedLines = this.cleanupLines(result);

    if (cleanedLines.length === 0) {
      return '';
    }

    return cleanedLines.join(eol);
  }

  /**
   * Find the delimiter before the given line index.
   * Priority: horizontal rule > header > start of document.
   *
   * @param lines - Array of content lines
   * @param fromIndex - Index of the ^no-publishing marker
   * @returns DelimiterResult with index and explicit type:
   *   - 'hr': Horizontal rule found
   *   - 'header': Header found (but no HR)
   *   - 'start': No delimiter found, start from document beginning
   *
   * Note: This explicit type eliminates ambiguity when index is 0
   * (header at line 0 vs. no delimiter found).
   */
  private findDelimiter(
    lines: string[],
    nonDelimiterLines: ReadonlySet<number>,
    fromIndex: number
  ): DelimiterResult {
    let lastHeaderIndex = -1;

    // Search backwards from marker
    for (let i = fromIndex - 1; i >= 0; i--) {
      const line = lines[i];

      if (nonDelimiterLines.has(i)) {
        continue;
      }

      const setextHeadingStart = this.getSetextHeadingStart(lines, nonDelimiterLines, i);
      if (setextHeadingStart !== undefined) {
        if (lastHeaderIndex === -1) {
          lastHeaderIndex = setextHeadingStart;
        }
        continue;
      }

      // Check for horizontal rule first (higher priority)
      if (this.horizontalRulePattern.test(line)) {
        // Found horizontal rule - this is the delimiter
        return { index: i, type: 'hr' };
      }

      // Track the last header we encounter (lower priority)
      if (lastHeaderIndex === -1 && this.headerPattern.test(line)) {
        lastHeaderIndex = i;
      }
    }

    // No horizontal rule found - use header if we found one
    if (lastHeaderIndex !== -1) {
      return { index: lastHeaderIndex, type: 'header' };
    }

    // No delimiter found, remove from start
    return { index: 0, type: 'start' };
  }

  private detectLineEnding(content: string): string {
    return content.includes('\r\n') ? '\r\n' : '\n';
  }

  /**
   * Two readings of the fenced blocks are combined, and every disagreement removes more:
   * the site renderer and a line by line scan. A marker is ignored only when both see code,
   * so a fence misread by either one cannot publish a marked section. A heading or a rule
   * seen as code or math by the renderer, or fenced inside raw HTML, never shortens the
   * section. The scan alone does not hide delimiters: it mistakes inline code such as ```x```
   * for a fence, and would then remove public text. It does when the renderer reads the
   * marker itself as code, since only the scan honours that marker.
   * Lines indented by four spaces or a tab count as code for both.
   */
  private findCodeLines(lines: string[]): CodeLines {
    const indented = lines.flatMap((line, index) =>
      this.indentedCodePattern.test(line) ? [index] : []
    );
    const ignoredMarker = new Set<number>(indented);
    const nonDelimiter = new Set<number>(indented);
    const rendererFenced = new Set<number>();
    const scanned = this.scanFencedLines(lines);

    for (const token of this.markdown.parse(lines.join('\n'), {})) {
      if (!token.map) {
        continue;
      }

      const [start, end] = token.map;
      if (token.type === 'fence') {
        for (let line = start; line < end; line++) {
          nonDelimiter.add(line);
          rendererFenced.add(line);
          if (scanned.has(line)) {
            ignoredMarker.add(line);
          }
        }
      } else if (token.type === 'math_block') {
        for (let line = start; line < end; line++) {
          nonDelimiter.add(line);
        }
      } else if (token.type === 'html_block') {
        for (const line of this.scanFencedLines(lines.slice(start, end))) {
          nonDelimiter.add(start + line);
        }
        // A rule or a heading in raw HTML is not rendered as one: the scan applies there too.
        for (let line = start; line < end; line++) {
          if (scanned.has(line)) {
            nonDelimiter.add(line);
          }
        }
      }
    }

    return {
      ignoredMarker,
      nonDelimiter,
      disputedNonDelimiter: new Set([...nonDelimiter, ...scanned]),
      rendererFenced,
    };
  }

  /** Lines following an opening fence, up to and including its closing fence. */
  private scanFencedLines(lines: string[]): Set<number> {
    const fenced = new Set<number>();
    let activeFence: string | null = null;

    lines.forEach((line, index) => {
      if (activeFence !== null) {
        fenced.add(index);
      }

      const fence = this.fencedCodePattern.exec(line)?.[1];
      if (!fence) {
        return;
      }

      if (activeFence === null) {
        activeFence = fence;
      } else if (fence[0] === activeFence[0] && fence.length >= activeFence.length) {
        activeFence = null;
      }
    });

    return fenced;
  }

  private getSetextHeadingStart(
    lines: string[],
    nonDelimiterLines: ReadonlySet<number>,
    underlineIndex: number
  ): number | undefined {
    if (!this.setextUnderlinePattern.test(lines[underlineIndex])) {
      return undefined;
    }

    const headingIndex = underlineIndex - 1;
    if (headingIndex < 0) {
      return undefined;
    }

    const headingLine = lines[headingIndex];
    if (headingLine.trim() === '' || nonDelimiterLines.has(headingIndex)) {
      return undefined;
    }

    return headingIndex;
  }

  private mergeRanges(
    ranges: Array<{ start: number; end: number }>
  ): Array<{ start: number; end: number }> {
    const sorted = [...ranges].sort((a, b) => a.start - b.start);
    const merged: Array<{ start: number; end: number }> = [];

    for (const range of sorted) {
      const last = merged[merged.length - 1];

      if (!last || range.start > last.end + 1) {
        merged.push({ ...range });
        continue;
      }

      last.end = Math.max(last.end, range.end);
    }

    return merged;
  }

  private cleanupLines(lines: string[]): string[] {
    const trimmed = [...lines];

    while (trimmed.length > 0 && trimmed[0].trim() === '') {
      trimmed.shift();
    }

    while (trimmed.length > 0 && trimmed[trimmed.length - 1].trim() === '') {
      trimmed.pop();
    }

    const cleaned: string[] = [];
    let previousWasBlank = false;

    for (const line of trimmed) {
      const isBlank = line.trim() === '';

      if (isBlank) {
        if (!previousWasBlank) {
          cleaned.push('');
        }
        previousWasBlank = true;
        continue;
      }

      cleaned.push(line);
      previousWasBlank = false;
    }

    return cleaned;
  }
}
