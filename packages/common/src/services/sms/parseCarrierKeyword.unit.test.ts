import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  randomCaseArbitrary,
  smsArgumentArbitrary,
  smsCarrierTerminatorsArbitrary,
  smsCarrierWordArbitrary,
  smsWhitespaceArbitrary,
} from '../../../testing/arbitraries';
import { parseCarrierKeyword } from './parseCarrierKeyword';
import { parseSmsCommand } from './parseSmsCommand';

describe('parseCarrierKeyword', () => {
  it.each([
    'STOP',
    'stop',
    ' Stop ',
    'STOP.',
    'unsubscribe',
    'END',
    'quit',
    'stopall',
    'revoke',
    'optout',
    'cancel',
  ])(
    'given %j, when parsed, then it is the carrier STOP keyword Twilio answers itself',
    (body) => {
      expect(parseCarrierKeyword(body)).toBe('STOP');
    },
  );

  it.each(['START', 'unstop', 'Start!'])(
    'given %j, when parsed, then it is the carrier START keyword',
    (body) => {
      expect(parseCarrierKeyword(body)).toBe('START');
    },
  );

  it.each(['HELP', 'help', 'Help?'])(
    'given %j, when parsed, then it is the carrier HELP keyword',
    (body) => {
      expect(parseCarrierKeyword(body)).toBe('HELP');
    },
  );

  it('given STOP followed by the longest run of punctuation a text can hold, when parsed, then it is the carrier STOP keyword', () => {
    expect(parseCarrierKeyword(`STOP${'!'.repeat(1596)}`)).toBe('STOP');
  });

  it.each([
    'stop it',
    'helpful',
    'show',
    'join',
    'yes',
    'info',
    '',
    'please stop',
  ])('given %j, when parsed, then it is not a carrier keyword', (body) => {
    expect(parseCarrierKeyword(body)).toBeNull();
  });
});

describe('parseCarrierKeyword properties', () => {
  const casedCarrierWordArbitrary = smsCarrierWordArbitrary.chain(
    ({ type, word }) =>
      fc.record({ type: fc.constant(type), cased: randomCaseArbitrary(word) }),
  );

  it('reads a carrier word in any case, padding and closing marks', () => {
    fc.assert(
      fc.property(
        casedCarrierWordArbitrary,
        smsCarrierTerminatorsArbitrary,
        smsWhitespaceArbitrary,
        ({ type, cased }, terminators, padding) => {
          expect(
            parseCarrierKeyword(`${padding}${cased}${terminators}${padding}`),
          ).toBe(type);
        },
      ),
    );
  });

  it('reads no carrier keyword when more words follow the carrier word', () => {
    fc.assert(
      fc.property(
        casedCarrierWordArbitrary,
        smsArgumentArbitrary,
        ({ cased }, words) => {
          expect(parseCarrierKeyword(`${cased} ${words}`)).toBeNull();
        },
      ),
    );
  });

  it('never reads a carrier word as an SMS command', () => {
    fc.assert(
      fc.property(
        casedCarrierWordArbitrary,
        smsCarrierTerminatorsArbitrary,
        ({ cased }, terminators) => {
          expect(parseSmsCommand(`${cased}${terminators}`).keyword).toBeNull();
        },
      ),
    );
  });
});
