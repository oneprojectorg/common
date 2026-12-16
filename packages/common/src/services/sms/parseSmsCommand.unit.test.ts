import {
  SMS_ARGUMENT_KEYWORDS,
  SMS_BARE_KEYWORDS,
  type SmsKeyword,
} from '@op/core/sms';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  randomCaseArbitrary,
  smsArgumentArbitrary,
  smsArgumentKeywordArbitrary,
  smsArgumentSeparatorArbitrary,
  smsBareKeywordArbitrary,
  smsTerminatorsArbitrary,
  smsWhitespaceArbitrary,
} from '../../../testing/arbitraries';
import { parseSmsCommand } from './parseSmsCommand';

describe('parseSmsCommand', () => {
  const none = { keyword: null, argument: null };
  const bare = (keyword: string) => ({ keyword, argument: null });

  it.each(SMS_BARE_KEYWORDS)(
    'given %s alone in any case or with trailing punctuation, when parsed, then it is a bare keyword',
    (keyword) => {
      expect(parseSmsCommand(keyword)).toEqual(bare(keyword));
      expect(parseSmsCommand(` ${keyword.toUpperCase()} `)).toEqual(
        bare(keyword),
      );
      expect(parseSmsCommand(`${keyword}!`)).toEqual(bare(keyword));
    },
  );

  it('given a bare keyword followed by other words, when parsed, then nothing is recognised', () => {
    expect(parseSmsCommand('join me')).toEqual(none);
    expect(parseSmsCommand('join the park vote')).toEqual(none);
  });

  it.each(SMS_ARGUMENT_KEYWORDS)(
    'given %s followed by an argument, when parsed, then the argument is kept, lowercased',
    (keyword) => {
      expect(parseSmsCommand(`${keyword.toUpperCase()} Columbus`)).toEqual({
        keyword,
        argument: 'columbus',
      });
      expect(parseSmsCommand(`${keyword}: 218!`)).toEqual({
        keyword,
        argument: '218',
      });
      expect(parseSmsCommand(`${keyword} 101.`)).toEqual({
        keyword,
        argument: '101',
      });
      expect(parseSmsCommand(`${keyword} columbus.`)).toEqual({
        keyword,
        argument: 'columbus',
      });
      expect(parseSmsCommand(keyword)).toEqual(bare(keyword));
    },
  );

  it('given a word that starts with a keyword, when parsed, then nothing is recognised', () => {
    expect(parseSmsCommand('joined')).toEqual(none);
    expect(parseSmsCommand('shown')).toEqual(none);
    expect(parseSmsCommand('showing columbus')).toEqual(none);
  });

  it('given INFO-HELP alone, when parsed, then it is the info-help keyword, never info with an argument', () => {
    expect(parseSmsCommand('INFO-HELP')).toEqual({
      keyword: 'info-help',
      argument: null,
    });
    expect(parseSmsCommand('info-help!')).toEqual({
      keyword: 'info-help',
      argument: null,
    });
  });

  it('given INFO-HELP followed by other words, when parsed, then nothing is recognised', () => {
    expect(parseSmsCommand('info-help list them')).toEqual(none);
  });

  it('given LANGUAGE alone in any case or with trailing punctuation, when parsed, then it is the language keyword', () => {
    expect(parseSmsCommand('LANGUAGE')).toEqual({
      keyword: 'language',
      argument: null,
    });
    expect(parseSmsCommand('Language!')).toEqual({
      keyword: 'language',
      argument: null,
    });
  });

  it('given LANGUAGE followed by other words, when parsed, then nothing is recognised', () => {
    expect(parseSmsCommand('language es')).toEqual(none);
  });

  it('given only digits or nothing, when parsed, then nothing is recognised', () => {
    expect(parseSmsCommand('214')).toEqual(none);
    expect(parseSmsCommand('12345678901')).toEqual(none);
    expect(parseSmsCommand('')).toEqual(none);
  });
});

describe('parseSmsCommand registration keywords', () => {
  it('given VOTE alone or with a decision name, when parsed, then it is the vote keyword with that argument', () => {
    expect(parseSmsCommand('VOTE')).toEqual({
      keyword: 'vote',
      argument: null,
    });
    expect(parseSmsCommand('vote columbus')).toEqual({
      keyword: 'vote',
      argument: 'columbus',
    });
  });

  it('given AGREE in any case, when parsed, then it is the agree keyword with no argument', () => {
    expect(parseSmsCommand('AGREE')).toEqual({
      keyword: 'agree',
      argument: null,
    });
    expect(parseSmsCommand('agree.')).toEqual({
      keyword: 'agree',
      argument: null,
    });
  });

  it('given a street address, when parsed, then nothing is recognised so the text reaches the dispatcher as a free reply', () => {
    expect(parseSmsCommand('375 S High St, Columbus, OH 43215')).toEqual({
      keyword: null,
      argument: null,
    });
  });
});

describe('parseSmsCommand properties', () => {
  const bareKeywords: ReadonlySet<SmsKeyword> = new Set(SMS_BARE_KEYWORDS);

  it('answers a well-formed command for any text', () => {
    fc.assert(
      fc.property(
        fc.oneof(fc.string(), fc.string({ unit: 'grapheme' })),
        (body) => {
          const { keyword, argument } = parseSmsCommand(body);

          if (keyword === null || bareKeywords.has(keyword)) {
            expect(argument).toBeNull();
          }
          if (argument !== null) {
            expect(argument).toBe(argument.trim());
            expect(argument).toBe(argument.toLowerCase());
            expect(argument.length).toBeGreaterThan(0);
          }
        },
      ),
    );
  });

  it('ignores whitespace around the text', () => {
    fc.assert(
      fc.property(
        fc.string(),
        smsWhitespaceArbitrary,
        smsWhitespaceArbitrary,
        (body, before, after) => {
          expect(parseSmsCommand(`${before}${body}${after}`)).toEqual(
            parseSmsCommand(body),
          );
        },
      ),
    );
  });

  it('ignores the case of ASCII text', () => {
    fc.assert(
      fc.property(fc.string().chain(randomCasePair), ({ text, cased }) => {
        expect(parseSmsCommand(cased)).toEqual(parseSmsCommand(text));
      }),
    );
  });

  it('reads a bare keyword in any case with one closing mark', () => {
    fc.assert(
      fc.property(
        smsBareKeywordArbitrary.chain(keywordCasePair),
        fc.constantFrom('', '.', '!'),
        smsWhitespaceArbitrary,
        ({ keyword, cased }, terminator, padding) => {
          expect(
            parseSmsCommand(`${padding}${cased}${terminator}${padding}`),
          ).toEqual({ keyword, argument: null });
        },
      ),
    );
  });

  it('reads no bare keyword when more words follow it', () => {
    fc.assert(
      fc.property(
        smsBareKeywordArbitrary,
        smsArgumentArbitrary,
        (keyword, words) => {
          expect(parseSmsCommand(`${keyword} ${words}`).keyword).toBeNull();
        },
      ),
    );
  });

  it('reads an argument keyword and its lowercased argument after any separator', () => {
    fc.assert(
      fc.property(
        smsArgumentKeywordArbitrary.chain(keywordCasePair),
        smsArgumentSeparatorArbitrary,
        smsArgumentArbitrary.chain(randomCasePair),
        smsTerminatorsArbitrary,
        ({ keyword, cased }, separator, argument, terminators) => {
          expect(
            parseSmsCommand(
              `${cased}${separator}${argument.cased}${terminators}`,
            ),
          ).toEqual({ keyword, argument: argument.text.toLowerCase() });
        },
      ),
    );
  });

  it('reads an argument keyword alone as a keyword with no argument', () => {
    fc.assert(
      fc.property(
        smsArgumentKeywordArbitrary,
        smsTerminatorsArbitrary,
        (keyword, terminators) => {
          expect(parseSmsCommand(`${keyword}${terminators}`)).toEqual({
            keyword,
            argument: null,
          });
        },
      ),
    );
  });
});

function randomCasePair(text: string) {
  return fc.record({
    text: fc.constant(text),
    cased: randomCaseArbitrary(text),
  });
}

function keywordCasePair<Keyword extends SmsKeyword>(keyword: Keyword) {
  return fc.record({
    keyword: fc.constant(keyword),
    cased: randomCaseArbitrary(keyword),
  });
}
