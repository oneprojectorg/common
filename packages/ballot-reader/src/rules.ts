import type { ExternalBallotBatchSnapshot } from '@op/types/externalBallotBatch';
import type { ExternalBallotReading } from '@op/types/externalBallotScan';

import type { BallotReaderIssue } from './types';

/**
 * Checks the filled circles against the ballot's rules: how many choices,
 * one rank per row and one row per rank, and the voter budget. Counting
 * checks the choices again with the rules of the vote; this only flags a
 * sheet for review.
 */
export const checkBallotRules = (
  snapshot: Pick<
    ExternalBallotBatchSnapshot,
    'isRanked' | 'rankCount' | 'voterBudget' | 'proposals'
  >,
  marks: ExternalBallotReading['marks'],
): BallotReaderIssue[] => {
  const filled = marks.filter(({ state }) => state === 'filled');
  const issues: BallotReaderIssue[] = [];

  if (snapshot.isRanked) {
    const hasRepeat = (keys: number[]) => new Set(keys).size < keys.length;

    if (
      hasRepeat(filled.map(({ rowIndex }) => rowIndex)) ||
      hasRepeat(filled.map(({ rankIndex }) => rankIndex))
    ) {
      issues.push('rank_conflict');
    }
  } else if (filled.length > snapshot.rankCount) {
    issues.push('too_many_choices');
  }

  if (isOverBudget(snapshot, filled)) {
    issues.push('over_budget');
  }

  return issues;
};

const isOverBudget = (
  {
    voterBudget,
    proposals,
  }: Pick<ExternalBallotBatchSnapshot, 'voterBudget' | 'proposals'>,
  filled: ExternalBallotReading['marks'],
): boolean => {
  const limit = voterBudget === null ? null : parseFormattedAmount(voterBudget);

  if (limit === null) {
    return false;
  }

  const chosen = new Set(filled.map(({ proposalId }) => proposalId));
  const costs = proposals
    .filter(({ id }) => chosen.has(id))
    .map(({ cost }) => (cost === null ? 0 : parseFormattedAmount(cost)));

  // A cost the reader cannot parse leaves the check to counting.
  if (costs.some((cost) => cost === null)) {
    return false;
  }

  return costs.reduce<number>((sum, cost) => sum + (cost ?? 0), 0) > limit;
};

const DIGIT_ZEROES = [0x30, 0x660, 0x6f0];

/**
 * Reads back an amount the batch stored formatted, such as `$1,250.50` or
 * `١٥٠٬٠٠٠ US$`. A separator followed by exactly three digits groups
 * thousands; any other last separator is the decimal point. Null when the
 * text holds no digits.
 */
export const parseFormattedAmount = (text: string): number | null => {
  const latin = text.replace(/[\u0660-\u0669\u06f0-\u06f9]/g, (digit) => {
    const code = digit.charCodeAt(0);
    const zero =
      DIGIT_ZEROES.find((start) => code >= start && code <= start + 9) ?? 0x30;

    return String(code - zero);
  });
  const number = latin.match(/\d[\d.,\u066b\u066c\u00a0\u202f'\u2019 ]*/)?.[0];

  if (number === undefined) {
    return null;
  }

  const separators = [...number.matchAll(/[.,\u066b]/g)];
  const last = separators.at(-1);
  const decimalIndex =
    last?.index !== undefined &&
    (last[0] === '\u066b' || !/^\d{3}(?!\d)/.test(number.slice(last.index + 1)))
      ? last.index
      : -1;
  const whole = number.slice(0, decimalIndex === -1 ? undefined : decimalIndex);
  const fraction = decimalIndex === -1 ? '' : number.slice(decimalIndex + 1);
  const digits = `${whole.replace(/\D/g, '')}.${fraction.replace(/\D/g, '')}`;
  const value = Number.parseFloat(digits);

  return Number.isFinite(value) ? value : null;
};
