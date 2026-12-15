import { findUnsafeContent, hasSvgRootElement } from '../asset-content-inspector';

function inspectSvg(svg: string): string | undefined {
  return findUnsafeContent('image/svg+xml', Buffer.from(svg));
}

describe('findUnsafeContent', () => {
  describe('SVG active content', () => {
    it.each([
      ['a script element', '<svg><script>alert(1)</script></svg>'],
      ['a namespace-prefixed script element', '<svg:svg xmlns:svg="x"><svg:script/></svg:svg>'],
      ['a script element with a dotted prefix', '<svg><a.b:script>alert(1)</a.b:script></svg>'],
      ['a spaced script element', '<svg>< script>alert(1)</script></svg>'],
      ['a foreignObject', '<svg><foreignObject><iframe/></foreignObject></svg>'],
      ['a namespace-prefixed foreignObject', '<svg><svg:foreignObject/></svg>'],
      ['a DOCTYPE', '<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "x.dtd"><svg/>'],
      ['a lower-case doctype', '<!doctype svg><svg/>'],
      ['an ENTITY declaration', '<!DOCTYPE svg [<!ENTITY a "b">]><svg/>'],
      ['an ENTITY declaration without a DOCTYPE', '<svg><!ENTITY a "b"></svg>'],
      ['an onload handler', '<svg onload="alert(1)"/>'],
      ['a javascript: href', '<svg><a href="javascript:alert(1)"/></svg>'],
      ['a &Tab; obfuscated javascript: href', '<svg><a href="java&Tab;script:alert(1)"/></svg>'],
      ['a &NewLine; obfuscated javascript: href', '<svg><a href="java&NewLine;script:x"/></svg>'],
      ['a &colon; obfuscated javascript: href', '<svg><a href="javascript&colon;alert(1)"/></svg>'],
      ['a &colon; in an xlink:href', "<svg><a xlink:href='javascript&colon;alert(1)'/></svg>"],
    ])('refuses %s', (_, svg) => {
      expect(inspectSvg(svg)).toBeDefined();
    });

    it.each([
      [
        '<set> on href',
        '<svg><a href="#x"><set attributeName="href" to="javascript:alert(1)"/></a></svg>',
      ],
      [
        '<set> on xlink:href',
        '<svg><a><set attributeName="xlink:href" to="javascript:x"/></a></svg>',
      ],
      [
        '<animate> on href',
        '<svg><a><animate attributeName="href" values="javascript:x"/></a></svg>',
      ],
      ['<animate> with single quotes', "<svg><a><animate attributeName='href' to='j'/></a></svg>"],
      [
        '<animate> after a > in a value',
        '<svg><a><animate title=">" attributeName="href"/></a></svg>',
      ],
      ['<animateTransform> on href', '<svg><a><animateTransform attributeName="href"/></a></svg>'],
      ['a prefixed <svg:set>', '<svg><svg:set attributeName="href" to="x"/></svg>'],
      ['an entity-obfuscated attributeName', '<svg><set attributeName="&#104;ref" to="x"/></svg>'],
    ])('refuses %s', (_, svg) => {
      expect(inspectSvg(svg)).toBe('SVG animates a link target');
    });

    it('accepts an animation of a harmless attribute', () => {
      const svg =
        '<svg xmlns="http://www.w3.org/2000/svg"><rect width="1" height="1">' +
        '<animate attributeName="width" from="1" to="5" dur="1s"/>' +
        '<set attributeName="fill" to="red"/></rect></svg>';

      expect(inspectSvg(svg)).toBeUndefined();
    });

    it('accepts a plain SVG with internal links', () => {
      const svg = '<svg xmlns="http://www.w3.org/2000/svg"><a href="#t"><rect/></a></svg>';

      expect(inspectSvg(svg)).toBeUndefined();
    });

    it('refuses an SVG that is not UTF-8 text', () => {
      expect(findUnsafeContent('image/svg+xml', Buffer.from('<svg/>', 'utf16le'))).toBe(
        'SVG is not UTF-8 text'
      );
    });
  });

  describe('SVG animation tags', () => {
    it('refuses a SMIL tag that never closes', () => {
      expect(inspectSvg('<svg><set attributeName="fill" to="red"')).toBe(
        'SVG contains an unterminated or oversized animation tag'
      );
    });

    it('refuses a SMIL tag longer than the bound', () => {
      const svg = `<svg><set title="${'a'.repeat(5000)}" attributeName="fill"/></svg>`;

      expect(inspectSvg(svg)).toBe('SVG contains an unterminated or oversized animation tag');
    });

    it('accepts a SMIL tag well within the bound', () => {
      const svg = `<svg><set title="${'a'.repeat(1000)}" attributeName="fill"/></svg>`;

      expect(inspectSvg(svg)).toBeUndefined();
    });
  });

  // Inputs shaped to make a backtracking pattern rescan the rest of the file from every tag.
  // The check compares the time at two sizes instead of an absolute time: a linear scan takes
  // about four times longer on four times the input, a quadratic one about sixteen times. The
  // threshold sits between the two, so a slow or busy machine does not fail the test but a
  // quadratic scan does. The verdict is part of the contract: unterminated SMIL tags are
  // refused, a flood of <svg> is plain content. Limit: a scan that grows slightly faster than linear
  // (up to about n^1.6) or a linear scan with a large constant is not caught by the ratio.
  describe('hostile inputs stay linear', () => {
    const SMALL_SIZE = 2 * 1024 * 1024;
    const GROWTH_FACTOR = 4;
    // Linear is about 4, quadratic about 16.
    const MAX_GROWTH = 10;
    // Below this, a timing is noise and does not count as the reference.
    const NOISE_FLOOR_MS = 5;
    const RUNS = 3;
    // Each case scans about 40 MB: the default 5 s of jest would be too tight on a slow agent.
    const TEST_TIMEOUT_MS = 30_000;

    function bestDuration(action: () => unknown): number {
      let best = Number.POSITIVE_INFINITY;
      for (let run = 0; run < RUNS; run++) {
        const startedAt = performance.now();
        action();
        best = Math.min(best, performance.now() - startedAt);
      }
      return best;
    }

    function expectLinearGrowth<T>(build: (size: number) => () => T, expected: T): void {
      const small = build(SMALL_SIZE);
      const large = build(SMALL_SIZE * GROWTH_FACTOR);
      small();

      const smallDuration = bestDuration(small);
      const largeDuration = bestDuration(large);

      expect(large()).toBe(expected);
      expect(largeDuration).toBeLessThanOrEqual(
        MAX_GROWTH * Math.max(smallDuration, NOISE_FLOOR_MS)
      );
    }

    it.each([
      [
        'unterminated <set " tags',
        '<set "',
        'SVG contains an unterminated or oversized animation tag',
      ],
      [
        'unterminated <animate tags',
        '<animate ',
        'SVG contains an unterminated or oversized animation tag',
      ],
      ['<svg tags', '<svg ', undefined],
      ['open angle brackets', '< ', undefined],
      ['attribute-like noise', ' onx href=" ', undefined],
    ])(
      'handles hostile input made of %s in linear time',
      (_, unit, expected) => {
        expectLinearGrowth((size) => {
          const svg = `<svg>${unit.repeat(Math.ceil(size / unit.length))}`;
          return () => inspectSvg(svg);
        }, expected);
      },
      TEST_TIMEOUT_MS
    );

    it(
      'finds the root of a flood of <svg tags in linear time',
      () => {
        expectLinearGrowth((size) => {
          const svg = Buffer.from('<svg '.repeat(Math.ceil(size / 5)));
          return () => hasSvgRootElement(svg);
        }, true);
      },
      TEST_TIMEOUT_MS
    );

    it(
      'gives up on a flood of unterminated comments in linear time',
      () => {
        expectLinearGrowth((size) => {
          const content = Buffer.from('<!-- '.repeat(Math.ceil(size / 5)));
          return () => hasSvgRootElement(content);
        }, false);
      },
      TEST_TIMEOUT_MS
    );
  });

  describe('other types', () => {
    it('ignores binary types', () => {
      expect(findUnsafeContent('image/png', Buffer.from([0x89, 0x50, 0x00]))).toBeUndefined();
    });

    it('refuses invalid JSON and NUL bytes in text', () => {
      expect(findUnsafeContent('application/json', Buffer.from('{'))).toBe('invalid JSON');
      expect(findUnsafeContent('text/plain', Buffer.from([0x61, 0x00]))).toBeDefined();
    });
  });
});

describe('hasSvgRootElement', () => {
  it.each([
    ['<svg/>', true],
    ['<?xml version="1.0"?>\n<svg xmlns="http://www.w3.org/2000/svg">', true],
    ['<svg:svg xmlns:svg="x"/>', true],
    ['<?xml version="1.0"?><a/>', false],
    ['<svgfoo/>', false],
    ['<?xml?><html><svg/></html>', false],
    ['<!-- <svg> --><a/>', false],
    ['<!-- c --><svg/>', true],
    ['<?xml version="1.0"?>\n<!-- c -->\n<?pi x?> <svg xmlns="x"/>', true],
    ['<svg:svg xmlns:svg="x"/>', true],
    ['<!-- never closed <svg/>', false],
    ['<?xml never closed <svg/>', false],
    ['', false],
  ])('%j gives %s', (content, expected) => {
    expect(hasSvgRootElement(Buffer.from(content))).toBe(expected);
  });

  it('is false for UTF-16 content', () => {
    expect(hasSvgRootElement(Buffer.from('<svg/>', 'utf16le'))).toBe(false);
  });
});
