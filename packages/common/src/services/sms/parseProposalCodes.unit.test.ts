import { describe, expect, it } from 'vitest';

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
