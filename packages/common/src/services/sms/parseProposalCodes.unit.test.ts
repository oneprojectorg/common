import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  invalidProposalCodeTokenArbitrary,
  proposalCodeSeparatorArbitrary,
  proposalCodeTokenArbitrary,
} from '../../../testing/arbitraries';
import { isProposalCode, parseProposalCodes } from './parseProposalCodes';

describe('parseProposalCodes', () => {
  it('parses space or comma separated codes and drops duplicates', () => {
    expect(parseProposalCodes(' 101, 102 101 ')).toEqual([101, 102]);
  });

  it('answers null when any token is not a code', () => {
    expect(parseProposalCodes('101 vote')).toBeNull();
    expect(parseProposalCodes('12')).toBeNull();
    expect(parseProposalCodes('')).toBeNull();
    expect(parseProposalCodes(',')).toBeNull();
  });
});

describe('isProposalCode', () => {
  it('accepts three to ten digits and nothing else', () => {
    expect(isProposalCode('101')).toBe(true);
    expect(isProposalCode('1234567890')).toBe(true);
    expect(isProposalCode('12')).toBe(false);
    expect(isProposalCode('12345678901')).toBe(false);
    expect(isProposalCode('10a')).toBe(false);
  });
});

describe('parseProposalCodes properties', () => {
  const tokensArbitrary = fc.array(proposalCodeTokenArbitrary, {
    minLength: 1,
    maxLength: 6,
  });

  const separatorsArbitrary = (count: number) =>
    fc.array(proposalCodeSeparatorArbitrary, {
      minLength: count,
      maxLength: count,
    });

  const join = (tokens: string[], separators: string[]) =>
    tokens
      .map((token, index) =>
        index === 0 ? token : `${separators[index - 1] ?? ' '}${token}`,
      )
      .join('');

  it('reads every code once, in the order the voter first wrote it', () => {
    fc.assert(
      fc.property(
        tokensArbitrary.chain((tokens) =>
          fc.record({
            tokens: fc.constant(tokens),
            separators: separatorsArbitrary(tokens.length - 1),
            leading: fc.constantFrom('', ' ', ', '),
            trailing: fc.constantFrom('', ' ', ' ,'),
          }),
        ),
        ({ tokens, separators, leading, trailing }) => {
          const body = `${leading}${join(tokens, separators)}${trailing}`;

          expect(parseProposalCodes(body)).toEqual([
            ...new Set(tokens.map(Number)),
          ]);
        },
      ),
    );
  });

  it('reads nothing when any token is not a code', () => {
    fc.assert(
      fc.property(
        tokensArbitrary.chain((tokens) =>
          fc.record({
            tokens: fc.constant(tokens),
            invalid: invalidProposalCodeTokenArbitrary,
            index: fc.nat({ max: tokens.length }),
            separators: separatorsArbitrary(tokens.length),
          }),
        ),
        ({ tokens, invalid, index, separators }) => {
          const withInvalid = [
            ...tokens.slice(0, index),
            invalid,
            ...tokens.slice(index),
          ];

          expect(parseProposalCodes(join(withInvalid, separators))).toBeNull();
        },
      ),
    );
  });

  it('reads nothing from separators alone', () => {
    fc.assert(
      fc.property(
        fc.array(proposalCodeSeparatorArbitrary, { maxLength: 4 }),
        (separators) => {
          expect(parseProposalCodes(separators.join(''))).toBeNull();
        },
      ),
    );
  });
});
