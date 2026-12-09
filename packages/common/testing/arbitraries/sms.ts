import {
  SMS_ARGUMENT_KEYWORDS,
  SMS_BARE_KEYWORDS,
  SMS_CARRIER_KEYWORD_TYPES,
  SMS_CARRIER_KEYWORDS,
} from '@op/core/sms';
import fc from 'fast-check';

const DIGITS = [...'0123456789'];
const WORD_CHARACTERS = [...'abcdefghijklmnopqrstuvwxyz0123456789-'];

export const randomCaseArbitrary = (text: string): fc.Arbitrary<string> =>
  fc
    .array(fc.boolean(), { minLength: text.length, maxLength: text.length })
    .map((upper) =>
      [...text]
        .map((char, index) =>
          upper[index] ? char.toUpperCase() : char.toLowerCase(),
        )
        .join(''),
    );

export const smsWhitespaceArbitrary = fc.string({
  unit: fc.constantFrom(' ', '\t', '\n'),
  maxLength: 3,
});

export const smsBareKeywordArbitrary = fc.constantFrom(...SMS_BARE_KEYWORDS);

export const smsArgumentKeywordArbitrary = fc.constantFrom(
  ...SMS_ARGUMENT_KEYWORDS,
);

// The separators a voter can put between a keyword and its argument.
export const smsArgumentSeparatorArbitrary = fc.constantFrom(
  ' ',
  '  ',
  '\n',
  ':',
  ': ',
  ',',
  ', ',
  '.',
  '. ',
  '!',
);

export const smsTerminatorsArbitrary = fc.string({
  unit: fc.constantFrom('.', '!'),
  maxLength: 3,
});

const smsWordArbitrary = fc.string({
  unit: fc.constantFrom(...WORD_CHARACTERS),
  minLength: 1,
  maxLength: 8,
});

export const smsArgumentArbitrary = fc
  .array(smsWordArbitrary, { minLength: 1, maxLength: 3 })
  .map((words) => words.join(' '));

export const smsCarrierWordArbitrary = fc
  .constantFrom(...SMS_CARRIER_KEYWORD_TYPES)
  .chain((type) =>
    fc.record({
      type: fc.constant(type),
      word: fc.constantFrom(...SMS_CARRIER_KEYWORDS[type]),
    }),
  );

export const smsCarrierTerminatorsArbitrary = fc.string({
  unit: fc.constantFrom('.', '!', '?'),
  maxLength: 3,
});

// A small pool makes repeats common; '0101' and '101' are the same code.
export const proposalCodeTokenArbitrary = fc.oneof(
  fc.constantFrom('101', '102', '0101', '9999999999'),
  fc.string({ unit: fc.constantFrom(...DIGITS), minLength: 3, maxLength: 10 }),
);

export const proposalCodeSeparatorArbitrary = fc.constantFrom(
  ' ',
  ',',
  ', ',
  ' , ',
  '\n',
  '\t',
);

// Each token holds no separator, so splitting keeps it whole.
export const invalidProposalCodeTokenArbitrary = fc.oneof(
  fc.string({ unit: fc.constantFrom(...DIGITS), minLength: 1, maxLength: 2 }),
  fc.string({ unit: fc.constantFrom(...DIGITS), minLength: 11, maxLength: 14 }),
  fc
    .tuple(
      fc.string({ unit: fc.constantFrom(...DIGITS), maxLength: 5 }),
      fc.constantFrom('a', 'x', '#', '-', '.', '+', 'é'),
      fc.string({ unit: fc.constantFrom(...DIGITS), maxLength: 5 }),
    )
    .map((parts) => parts.join('')),
);

// Graphemes include emoji, which take two UTF-16 units and must never be cut.
export const smsTextArbitrary = fc.string({ unit: 'grapheme', maxLength: 80 });

export const smsLineArbitrary = fc
  .array(
    fc.oneof(
      fc.string({ unit: 'grapheme-ascii', minLength: 1, maxLength: 12 }),
      fc.string({ unit: 'grapheme', minLength: 1, maxLength: 4 }),
    ),
    { maxLength: 12 },
  )
  .map((words) => words.join(' ').replaceAll('\n', ' '));
