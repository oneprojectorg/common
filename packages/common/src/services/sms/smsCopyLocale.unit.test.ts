import { describe, expect, it } from 'vitest';

import { SUPPORTED_LOCALES } from '../translation/locales';
import { smsCommandAckMessage } from './constants';
import { formatSmsBallot, formatSmsBallotSubmitted } from './formatSmsBallot';
import {
  formatSmsBallotPageHeading,
  formatSmsBrowseMoreFooter,
} from './formatSmsBallotBrowse';
import { formatSmsDecisionInfo } from './formatSmsDecisionInfo';
import { formatSmsDecisionList } from './formatSmsDecisionList';
import { formatSmsAddressResolved } from './formatSmsEnrolment';
import { formatSmsCommandList, formatSmsHelp } from './formatSmsHelp';
import { formatSmsProposalInfo } from './formatSmsProposals';
import { toSmsCopyLocale } from './smsCopyLocale';
import { formatSmsLanguageMenu } from './smsLanguageMenu';

const NON_ENGLISH = SUPPORTED_LOCALES.filter((locale) => locale !== 'en');

describe('toSmsCopyLocale', () => {
  it('given a supported locale, then the copy is in that locale; a missing locale falls back to English', () => {
    for (const locale of SUPPORTED_LOCALES) {
      expect(toSmsCopyLocale(locale)).toBe(locale);
    }
    expect(toSmsCopyLocale(undefined)).toBe('en');
  });
});

describe.each(NON_ENGLISH)('%s copy', (locale) => {
  const samples = (target: typeof locale | 'en') => ({
    ack: smsCommandAckMessage(target),
    help: formatSmsHelp({ onLine: false, locale: target }),
    commands: formatSmsCommandList(target),
    menu: formatSmsLanguageMenu(target).split('\n')[0],
    decisionList: formatSmsDecisionList({ decisions: [], locale: target }),
    decisionInfo: formatSmsDecisionInfo({
      locale: target,
      name: 'Park Funding',
      slug: 'park-funding',
      phaseName: 'Voting',
      votingOpen: true,
      proposalCount: 2,
    }),
    attestation: formatSmsAddressResolved({
      termLabel: null,
      decisionName: 'Park Funding',
      attestation: 'I live here.',
      locale: target,
    }),
    browseHeading: formatSmsBallotPageHeading({
      scope: 'Park Funding',
      total: 6,
      count: 5,
      continued: false,
      locale: target,
    }),
    browseFooter: formatSmsBrowseMoreFooter(target),
    proposalInfo: formatSmsProposalInfo({
      code: 101,
      title: 'Bike lane',
      cost: '$310,000',
      summary: null,
      locale: target,
    }),
    ballot: formatSmsBallot({
      scope: 'Park Funding',
      picks: [{ position: 1, code: 101, title: 'Bike lane', cost: null }],
      allocated: null,
      unspent: null,
      review: true,
      locale: target,
    }),
    submitted: formatSmsBallotSubmitted({ onLine: true, locale: target }),
  });

  it('given every formatter, then the text differs from English', () => {
    const english = samples('en');
    for (const [name, text] of Object.entries(samples(locale))) {
      expect(text, name).not.toEqual(english[name as keyof typeof english]);
    }
  });

  it('keeps the commands a member texts back in English', () => {
    const { help, commands, decisionInfo, ballot } = samples(locale);
    expect(help).toContain('SHOW columbus');
    expect(help).toContain('STOP');
    for (const command of ['SHOW', 'VOTE', 'AGREE', 'PROPOSALS', 'SUBMIT']) {
      expect(commands).toContain(command);
    }
    expect(decisionInfo).toContain('VOTE park-funding');
    expect(ballot.join('\n')).toContain('SUBMIT');
  });
});

describe('Spanish copy', () => {
  it('given es, then the decision info arrives in Spanish', () => {
    expect(
      formatSmsDecisionInfo({
        locale: 'es',
        name: 'Park Funding',
        slug: 'park-funding',
        phaseName: 'Voting',
        votingOpen: true,
        proposalCount: 2,
      }),
    ).toBe(
      'Park Funding (park-funding): fase Voting, votacion abierta, 2 propuestas.\nEnvia VOTE park-funding para registrarte, o PROPOSALS park-funding para explorar.',
    );
  });

  it('keeps the Spanish copy GSM-7-safe: no accents on a, i, o or u', () => {
    const samples = [
      formatSmsHelp({ onLine: true, locale: 'es' }),
      formatSmsHelp({ onLine: false, locale: 'es' }),
      formatSmsDecisionInfo({
        locale: 'es',
        name: 'X',
        slug: 'x',
        phaseName: null,
        votingOpen: false,
        proposalCount: 1,
      }),
    ];
    for (const text of samples) {
      expect(text).not.toMatch(/[áíóúÁÍÓÚ]/);
    }
  });
});
