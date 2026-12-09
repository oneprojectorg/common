import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  smsLineArbitrary,
  smsTextArbitrary,
} from '../../../testing/arbitraries';
import {
  SMS_MAX_BODY_LENGTH,
  clipSmsText,
  countSmsSegments,
  splitSmsBody,
} from './text';

describe('countSmsSegments', () => {
  it('given GSM text of 160 characters or fewer, then it costs one segment', () => {
    expect(countSmsSegments('Welcome to Common!')).toBe(1);
    expect(countSmsSegments('a'.repeat(160))).toBe(1);
  });

  it('given GSM text over 160 characters, then each segment carries 153 characters', () => {
    expect(countSmsSegments('a'.repeat(161))).toBe(2);
    expect(countSmsSegments('a'.repeat(306))).toBe(2);
    expect(countSmsSegments('a'.repeat(307))).toBe(3);
  });

  it('given a GSM extension character, then it counts as two characters', () => {
    expect(countSmsSegments(`${'a'.repeat(158)}€`)).toBe(1);
    expect(countSmsSegments(`${'a'.repeat(159)}€`)).toBe(2);
  });

  it('given one character outside GSM, then the whole body counts in UCS-2 units of 70, then 67 per segment', () => {
    expect(countSmsSegments(`ع${'a'.repeat(69)}`)).toBe(1);
    expect(countSmsSegments(`ع${'a'.repeat(70)}`)).toBe(2);
    expect(countSmsSegments('ع'.repeat(134))).toBe(2);
    expect(countSmsSegments('ع'.repeat(135))).toBe(3);
  });

  it('given an emoji, then it counts as two UCS-2 units', () => {
    expect(countSmsSegments('🎉'.repeat(35))).toBe(1);
    expect(countSmsSegments('🎉'.repeat(36))).toBe(2);
  });
});

describe('clipSmsText', () => {
  it('given text within the limit, then it is returned whole', () => {
    expect(clipSmsText('short', 10)).toBe('short');
  });

  it('given text over the limit, then it is cut to the limit with a three-dot ellipsis that stays in the GSM-7 basic set', () => {
    const clipped = clipSmsText('a long sentence', 8);

    expect(clipped).toBe('a lon...');
    expect(clipped).toHaveLength(8);
    expect(clipped).toMatch(/^[\x20-\x7E]*$/);
  });

  it('given an emoji that straddles the cut, then the cut moves before it so no half character is sent', () => {
    const clipped = clipSmsText('abcdef🎉ghij', 10);

    expect(clipped).toBe('abcdef...');
    expect(clipped).not.toMatch(/\p{Surrogate}/u);
  });

  it('given an emoji that fits before the cut, then it is kept whole and the limit still counts it as two units', () => {
    const clipped = clipSmsText('ab🎉cdefghij', 10);

    expect(clipped).toBe('ab🎉cde...');
    expect(clipped).toHaveLength(10);
  });

  it('given a single emoji within the limit, then it is returned whole, not dropped', () => {
    expect(clipSmsText('🎉', 2)).toBe('🎉');
    expect(clipSmsText('🎉', 4)).toBe('🎉');
  });

  it('given text made only of emoji and room for one, then one whole emoji is kept before the ellipsis', () => {
    const clipped = clipSmsText('🎉🎉🎉🎉', 5);

    expect(clipped).toBe('🎉...');
    expect(clipped).toHaveLength(5);
  });

  it('given text made only of emoji and room for less than one, then only the ellipsis is sent, never half a character', () => {
    const clipped = clipSmsText('🎉🎉🎉', 4);

    expect(clipped).toBe('...');
    expect(clipped).not.toMatch(/\p{Surrogate}/u);
  });

  it.each([
    ['ab🎉cdefghij', 10],
    ['🎉🎉🎉🎉🎉', 7],
    ['a🎉b🎉c🎉d', 6],
    ['abcdef🎉ghij', 10],
  ])(
    'given %j clipped to %i, then the result fits the limit in UTF-16 units and holds no half character',
    (text, max) => {
      const clipped = clipSmsText(text, max);

      expect(clipped.length).toBeLessThanOrEqual(max);
      expect(clipped).not.toMatch(/\p{Surrogate}/u);
    },
  );
});

describe('splitSmsBody', () => {
  const lines = Array.from(
    { length: 40 },
    (_, i) => `${i + 1}. ${'x'.repeat(90)}`,
  );

  it('given lines that fit one text, then one body carries the heading, every line and the footer', () => {
    expect(
      splitSmsBody({
        heading: 'Head:',
        lines: ['one', 'two'],
        footer: 'Foot.',
      }),
    ).toEqual(['Head:\none\ntwo\nFoot.']);
  });

  it('given more lines than one text holds, then every body fits, the heading opens the first, the footer closes the last, and each body is numbered', () => {
    const bodies = splitSmsBody({ heading: 'Head:', lines, footer: 'Foot.' });

    expect(bodies.length).toBeGreaterThan(1);
    bodies.forEach((body) => {
      expect(body.length).toBeLessThanOrEqual(SMS_MAX_BODY_LENGTH);
    });
    expect(bodies[0]!.startsWith(`Head: (1/${bodies.length})`)).toBe(true);
    expect(bodies.at(-1)!.endsWith('Foot.')).toBe(true);
    bodies.slice(0, -1).forEach((body) => {
      expect(body.endsWith('Foot.')).toBe(false);
    });
    expect(bodies[1]!.startsWith(`(2/${bodies.length})`)).toBe(true);
    expect(bodies.flatMap((body) => body.split('\n'))).toEqual(
      expect.arrayContaining(lines),
    );
  });

  it('given no lines, then the heading and footer still form one body', () => {
    expect(
      splitSmsBody({ heading: 'Head:', lines: [], footer: 'Foot.' }),
    ).toEqual(['Head:\nFoot.']);
  });
});

describe('splitSmsBody with a character wider than the remaining room', () => {
  it('takes the whole character instead of looping forever', () => {
    const bodies = splitSmsBody({ lines: ['\u{1F600}\u{1F600}'], max: 10 });

    expect(bodies.join('')).toContain('\u{1F600}');
    expect(bodies.length).toBeGreaterThan(0);
  });
});

describe('splitSmsBody with one line longer than a text', () => {
  it('given a single line of 4000 characters, then it is cut at word boundaries into numbered texts that each fit', () => {
    const line = Array.from({ length: 500 }, (_, i) => `word${i}`).join(' ');

    const bodies = splitSmsBody({ lines: [line] });

    expect(bodies.length).toBeGreaterThan(1);
    for (const body of bodies) {
      expect(body.length).toBeLessThanOrEqual(1600);
      expect(body).toMatch(/^\(\d+\/\d+\)\n/);
    }
    expect(bodies.map((b) => b.replace(/^\(\d+\/\d+\)\n/, '')).join(' ')).toBe(
      line,
    );
  });

  it('given a single word longer than a text, then it is hard-cut so no text exceeds the limit', () => {
    const bodies = splitSmsBody({ lines: ['x'.repeat(3300)] });

    expect(bodies).toHaveLength(3);
    for (const body of bodies) {
      expect(body.length).toBeLessThanOrEqual(1600);
    }
  });
});

// ES2022 has no String.prototype.isWellFormed.
const LONE_SURROGATE =
  /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

const ELLIPSIS = '...';

describe('clipSmsText properties', () => {
  it('never returns more units than the limit', () => {
    fc.assert(
      fc.property(
        smsTextArbitrary,
        fc.integer({ min: ELLIPSIS.length, max: 100 }),
        (text, max) => {
          expect(clipSmsText(text, max).length).toBeLessThanOrEqual(max);
        },
      ),
    );
  });

  it('returns text within the limit unchanged', () => {
    fc.assert(
      fc.property(
        smsTextArbitrary,
        fc.integer({ min: 0, max: 100 }),
        (text, extra) => {
          expect(clipSmsText(text, text.length + extra)).toBe(text);
        },
      ),
    );
  });

  it('cuts longer text to a prefix plus an ellipsis, never half a character', () => {
    fc.assert(
      fc.property(
        // Four graphemes are at least four units, one past the ellipsis.
        fc
          .string({ unit: 'grapheme', minLength: 4, maxLength: 80 })
          .chain((text) =>
            fc.record({
              text: fc.constant(text),
              max: fc.integer({ min: ELLIPSIS.length, max: text.length - 1 }),
            }),
          ),
        ({ text, max }) => {
          const clipped = clipSmsText(text, max);

          expect(clipped.endsWith(ELLIPSIS)).toBe(true);
          expect(text.startsWith(clipped.slice(0, -ELLIPSIS.length))).toBe(
            true,
          );
          expect(clipped).not.toMatch(LONE_SURROGATE);
        },
      ),
    );
  });
});

describe('splitSmsBody properties', () => {
  const labelArbitrary = fc.option(
    fc.string({ unit: 'grapheme-ascii', minLength: 1, maxLength: 20 }),
    { nil: undefined },
  );

  const splitInputArbitrary = fc.record({
    heading: labelArbitrary,
    footer: labelArbitrary,
    lines: fc.array(smsLineArbitrary, { maxLength: 15 }),
    max: fc.integer({ min: 60, max: 300 }),
  });

  it('never returns a body over the limit or with half a character', () => {
    fc.assert(
      fc.property(splitInputArbitrary, (input) => {
        for (const body of splitSmsBody(input)) {
          expect(body.length).toBeLessThanOrEqual(input.max);
          expect(body).not.toMatch(LONE_SURROGATE);
        }
      }),
    );
  });

  it('keeps every character of every line, in order', () => {
    fc.assert(
      fc.property(splitInputArbitrary, (input) => {
        const bodies = splitSmsBody(input);

        const content = bodies.flatMap((body, index) =>
          contentLines({ body, index, total: bodies.length, ...input }),
        );
        expect(withoutWhitespace(content)).toBe(withoutWhitespace(input.lines));
      }),
    );
  });

  it('opens with the heading, closes with the footer and numbers every body of a split', () => {
    fc.assert(
      fc.property(splitInputArbitrary, (input) => {
        const bodies = splitSmsBody(input);
        const total = bodies.length;

        expect(total).toBeGreaterThan(0);
        if (input.heading) {
          expect(bodies[0]?.startsWith(input.heading)).toBe(true);
        }
        if (input.footer) {
          expect(bodies.at(-1)?.endsWith(input.footer)).toBe(true);
        }
        bodies.forEach((body, index) => {
          const [firstLine = ''] = body.split('\n');
          if (total > 1) {
            expect(firstLine.endsWith(`(${index + 1}/${total})`)).toBe(true);
          } else if (input.heading) {
            // A heading can itself look like a marker, so compare it whole.
            // With no heading, the content property catches an added marker.
            expect(firstLine).toBe(input.heading);
          }
        });
      }),
      {
        examples: [
          [{ heading: '(1/1)', footer: undefined, lines: [], max: 60 }],
        ],
      },
    );
  });
});

const contentLines = ({
  body,
  index,
  total,
  heading,
  footer,
}: {
  body: string;
  index: number;
  total: number;
  heading?: string;
  footer?: string;
}): string[] => {
  const lines = body.split('\n');
  const hasHead = (index === 0 && Boolean(heading)) || total > 1;
  const hasFoot = index === total - 1 && Boolean(footer);
  return lines.slice(hasHead ? 1 : 0, hasFoot ? -1 : undefined);
};

const withoutWhitespace = (lines: readonly string[]) =>
  lines.join('').replace(/\s/g, '');
