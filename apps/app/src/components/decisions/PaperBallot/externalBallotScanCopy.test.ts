import { describe, expect, it } from 'vitest';

import en from '../../../lib/i18n/dictionaries/en.json';
import {
  ASIDE_REASONS,
  ASIDE_REASON_MESSAGE_KEYS,
  COUNT_REFUSAL_MESSAGE_KEYS,
  EXTERNAL_BALLOT_READER_ISSUES,
  SCAN_STATUS_BADGES,
  getScanIssueMessageKeys,
  hasChoiceIssue,
  hasSheetNumberIssue,
} from './externalBallotScanCopy';

const messages: Record<string, string> = en.paperBallot;

describe('getScanIssueMessageKeys', () => {
  it.each(EXTERNAL_BALLOT_READER_ISSUES)(
    'words the reader issue "%s"',
    (code) => {
      const [key] = getScanIssueMessageKeys({
        status: 'needs_review',
        issues: [code],
      });

      expect(key).toBeDefined();
      expect(key).not.toBe('issueUnknown');
      expect(messages[key ?? '']).toBeTruthy();
    },
  );

  it('gives each reader issue its own words', () => {
    const keys = EXTERNAL_BALLOT_READER_ISSUES.flatMap((code) =>
      getScanIssueMessageKeys({ status: 'needs_review', issues: [code] }),
    );

    expect(new Set(keys).size).toBe(EXTERNAL_BALLOT_READER_ISSUES.length);
  });

  it('words a code it does not know in general terms, once', () => {
    expect(
      getScanIssueMessageKeys({
        status: 'needs_review',
        issues: ['new_code', 'another_new_code'],
      }),
    ).toEqual(['issueUnknown']);
  });

  it('says first that a photo could not be read', () => {
    expect(
      getScanIssueMessageKeys({ status: 'failed', issues: ['stray_mark'] }),
    ).toEqual(['issueReadFailed', 'issueStrayMark']);
  });

  it('says nothing about a sheet read without problems', () => {
    expect(getScanIssueMessageKeys({ status: 'ready', issues: [] })).toEqual(
      [],
    );
  });
});

describe('issue fields', () => {
  it('ties the number issues to the sheet number and the mark issues to the choices', () => {
    expect(hasSheetNumberIssue(['number_uncertain'])).toBe(true);
    expect(hasSheetNumberIssue(['rank_conflict'])).toBe(false);
    expect(hasChoiceIssue(['rank_conflict'])).toBe(true);
    expect(hasChoiceIssue(['qr_unreadable'])).toBe(false);
  });
});

describe('copy', () => {
  it('has words for every refusal, reason and status', () => {
    const keys = [
      ...Object.values(COUNT_REFUSAL_MESSAGE_KEYS),
      ...Object.values(ASIDE_REASON_MESSAGE_KEYS),
      ...Object.values(SCAN_STATUS_BADGES).map(({ key }) => key),
    ];

    expect(keys.filter((key) => !messages[key])).toEqual([]);
  });

  it('offers the five reasons to set a sheet aside, in order', () => {
    expect(ASIDE_REASONS).toEqual([
      'blank',
      'unreadable',
      'not_a_ballot',
      'wrong_sheet',
      'other',
    ]);
  });
});
