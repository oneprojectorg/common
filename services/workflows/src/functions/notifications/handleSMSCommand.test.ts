import { InngestTestEngine } from '@inngest/test';
import {
  SMS_MAX_BODY_LENGTH,
  affirmVoterAttestation,
  findVoterEnrolment,
  formatSmsDecisionInfo,
  formatSmsHelp,
  formatSmsLanguageConfirmation,
  formatSmsLanguageMenu,
  getUserLocale,
  parsePhoneNumber,
  removeDecisionPublicAccess,
  resolveVoterAddress,
  setUserLocale,
  submitVote,
} from '@op/common';
import { TestTranslationDataManager } from '@op/common/testing';
import { mockCollab } from '@op/common/testing/mocks/collab';
import { mockTranslateText } from '@op/common/testing/mocks/deepl';
import { mockCapture } from '@op/common/testing/mocks/posthog';
import { SMS_KEYWORDS } from '@op/core/sms';
import { and, asc, db, eq, inArray } from '@op/db/client';
import {
  ProcessStatus,
  contentTranslations,
  decisionsVoteDraftProposals,
  processInstances,
  profileUsers,
  proposals,
  smsMessages,
} from '@op/db/schema';
import { Events, inngest } from '@op/events';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { memoryGeocoder } from '../../../testing/mocks/geocoder';
import {
  recordedSms,
  refuseSmsTo,
  resetRecordedSms,
} from '../../../testing/mocks/sms';
import { SmsCommandFixture } from '../../../testing/smsCommandFixture';
import { smsInboundEvent } from '../../../testing/smsInboundEvent';
import { handleSMSCommand } from './handleSMSCommand';

const NUMBERS = {
  member: '+15005550090',
  wrongSlug: '+15005550091',
  submitting: '+15005550093',
  stranger: '+15005550094',
  chatter: '+15005550095',
  langPick: '+15005550107',
  langAlready: '+15005550108',
  langSame: '+15005550110',
  langEnrol: '+15005550109',
  langMenu: '+15005550110',
  langSwitchEnrol: '+15005550111',
  showEs: '+15005550112',
  helpEs: '+15005550113',
  contentBrowse: '+15005550114',
  contentInfo: '+15005550115',
  contentVote: '+15005550116',
  contentFailOpen: '+15005550117',
  contentPick: '+15005550118',
  showFr: '+15005550119',
  showPt: '+15005550120',
  showAr: '+15005550121',
  showBn: '+15005550122',
  showSo: '+15005550123',
  showHu: '+15005550125',
  bareInfo: '+15005550097',
  infoHelp: '+15005550038',
  owner: '+15005550098',
  outsider: '+15005550099',
  codeReply: '+15005550089',
  lister: '+15005550088',
  longText: '+15005550087',
  publicOnly: '+15005550086',
  refused: '+15005550085',
  flagOff: '+15005550084',
  lineMember: '+15005550080',
  lineSlugMember: '+15005550081',
  unboundLineMember: '+15005550082',
  lineStranger: '+15005550092',
  pickSlugHint: '+15005550105',
  submitEmpty: '+15005550106',
  linePrivateOwner: '+15005550011',
  agreeRemoved: '+15005550012',
  pickStrangerEnrolment: '+15005550013',
  pickOwnerOnly: '+15005550014',
  enrolStart: '+15005550070',
  enrolAddress: '+15005550071',
  enrolNotFound: '+15005550072',
  enrolOutside: '+15005550073',
  enrolDown: '+15005550018',
  enrolTwoLines: '+15005550019',
  enrolAgree: '+15005550074',
  agreeNothing: '+15005550075',
  agreeClosed: '+15005550035',
  voteNoRule: '+15005550076',
  freeNothing: '+15005550077',
  freeLine: '+15005550036',
  voteNoSlug: '+15005550078',
  browseFirst: '+15005550060',
  browseMore: '+15005550061',
  browseNoCursor: '+15005550062',
  infoFound: '+15005550063',
  infoUnknown: '+15005550064',
  browseUnenrolled: '+15005550065',
  browseClosed: '+15005550066',
  infoStranger: '+15005550067',
  browseOtherSlug: '+15005550068',
  pickFirst: '+15005550040',
  pickTwo: '+15005550041',
  pickOver: '+15005550042',
  pickList: '+15005550043',
  pickRemove: '+15005550044',
  pickMove: '+15005550045',
  pickDone: '+15005550046',
  pickSubmit: '+15005550047',
  pickUnknown: '+15005550048',
  pickUnenrolled: '+15005550049',
  pickLimit: '+15005550050',
  pickOtherLine: '+15005550051',
  pickBrowsedSubmit: '+15005550124',
  pickClosed: '+15005550052',
  pickRetry: '+15005550053',
  pickAfterList: '+15005550031',
  pickAfterEdit: '+15005550032',
  pickWhilePending: '+15005550054',
  pickStranger: '+15005550055',
  pickUncapped: '+15005550022',
  pickRevoked: '+15005550023',
  pickUnpriced: '+15005550025',
  pickSlugRewritten: '+15005550026',
  browseOtherLine: '+15005550069',
  browseUnpublished: '+15005550059',
  browseRewritten: '+15005550057',
  browseRejected: '+15005550056',
  browseSlugRewritten: '+15005550058',
  enrolRewrite: '+15005550079',
  enrolSwitch: '+15005550083',
  agreeRewritten: '+15005550027',
  pickDeleted: '+15005550028',
  pickMisconfigured: '+15005550029',
  pickRepriced: '+15005550030',
} as const;

const LINES = {
  bare: '+16145550130',
  slug: '+16145550131',
  unbound: '+16145550132',
  private: '+16145550180',
  agreeRemoved: '+16145550181',
  agreeClosed: '+16145550188',
  pickStrangerEnrolment: '+16145550182',
  langEnrol: '+16145550200',
  langSwitchEnrol: '+16145550201',
  enrolStart: '+16145550133',
  enrolAddress: '+16145550134',
  enrolNotFound: '+16145550135',
  enrolOutside: '+16145550136',
  enrolDown: '+16145550185',
  enrolTwoA: '+16145550186',
  enrolTwoB: '+16145550187',
  enrolAgree: '+16145550137',
  freeLine: '+16145550189',
  browseFirst: '+16145550138',
  browseMore: '+16145550139',
  infoFound: '+16145550140',
  infoUnknown: '+16145550141',
  browseUnenrolled: '+16145550142',
  browseClosed: '+16145550143',
  infoStranger: '+16145550159',
  browseOtherSlug: '+16145550160',
  pickFirst: '+16145550144',
  pickTwo: '+16145550145',
  pickOver: '+16145550146',
  pickList: '+16145550147',
  pickRemove: '+16145550148',
  pickMove: '+16145550149',
  pickDone: '+16145550150',
  pickSubmit: '+16145550151',
  pickUnknown: '+16145550152',
  pickSlugHint: '+16145550154',
  submitEmpty: '+16145550155',
  pickUnenrolled: '+16145550153',
  pickLimit: '+16145550161',
  pickOtherLineA: '+16145550195',
  pickOtherLineB: '+16145550196',
  pickBrowsedSubmit: '+16145550200',
  pickClosed: '+16145550197',
  pickRetry: '+16145550198',
  pickAfterList: '+16145550176',
  pickAfterEdit: '+16145550177',
  pickPendingA: '+16145550162',
  pickPendingB: '+16145550163',
  pickStranger: '+16145550164',
  pickUncapped: '+16145550166',
  pickRevoked: '+16145550167',
  pickUnpriced: '+16145550169',
  browseOtherLineA: '+16145550192',
  browseOtherLineB: '+16145550193',
  browseUnpublished: '+16145550194',
  browseRewritten: '+16145550199',
  browseRejected: '+16145550165',
  enrolRewrite: '+16145550190',
  enrolSwitch: '+16145550191',
  agreeRewritten: '+16145550170',
  pickDeleted: '+16145550171',
  pickMisconfigured: '+16145550172',
  pickRepriced: '+16145550173',
  contentBrowse: '+16145550202',
  contentInfo: '+16145550203',
  contentVote: '+16145550204',
  contentFailOpen: '+16145550205',
  contentPick: '+16145550206',
} as const;

beforeEach(() => {
  resetRecordedSms();
  memoryGeocoder.reset();
});

describe('handleSMSCommand against the database', () => {
  it('given a member texts SHOW and the slug of a decision in a voting phase, then they get its phase, that voting is open and how many proposals are on the ballot', async ({
    task,
    onTestFinished,
  }) => {
    const fixture = new SmsCommandFixture(task.id, onTestFinished);
    const phone = parsePhoneNumber(NUMBERS.member);
    const member = await fixture.createPhoneOnlyAccount(phone);
    const { instanceProfileId, slug } = await fixture.createVotingInstance({
      owner: member,
      name: `Park Funding ${task.id}`,
      proposalTitles: [
        { title: 'Fifth Ave crosswalk lighting', budget: 85_000 },
        { title: 'Cleveland Ave protected bike lane', budget: 310_000 },
      ],
    });
    await fixture.addMember(instanceProfileId, member);
    const t = new InngestTestEngine({ function: handleSMSCommand });

    const { result } = await t.execute({
      events: [
        smsInboundEvent({ from: phone, keyword: 'show', argument: slug }),
      ],
    });

    expect(result).toEqual({ message: 'decision sent' });
    expect(recordedSms.map((sms) => sms.body)).toEqual([
      `Park Funding ${task.id} (${slug}): Voting phase, voting open, 2 proposals.\nText VOTE ${slug} to register, or PROPOSALS ${slug} to browse.`,
    ]);
  });

  it('given a member whose language is Spanish texts SHOW with a slug, then the description arrives in Spanish', async ({
    task,
    onTestFinished,
  }) => {
    const fixture = new SmsCommandFixture(task.id, onTestFinished);
    const phone = parsePhoneNumber(NUMBERS.showEs);
    const member = await fixture.createPhoneOnlyAccount(phone);
    await setUserLocale({ authUserId: member.authUserId, locale: 'es' });
    const { instanceProfileId, slug } = await fixture.createVotingInstance({
      owner: member,
      name: `Fondos del Parque ${task.id}`,
      proposalTitles: [{ title: 'Cruce peatonal', budget: 85_000 }],
    });
    await fixture.addMember(instanceProfileId, member);
    const t = new InngestTestEngine({ function: handleSMSCommand });

    const { result } = await t.execute({
      events: [
        smsInboundEvent({ from: phone, keyword: 'show', argument: slug }),
      ],
    });

    expect(result).toEqual({ message: 'decision sent' });
    expect(recordedSms.map((sms) => sms.body)).toEqual([
      `Fondos del Parque ${task.id} (${slug}): fase Voting, votacion abierta, 1 propuesta.\nEnvia VOTE ${slug} para registrarte, o PROPOSALS ${slug} para explorar.`,
    ]);
  });

  it.for([
    ['fr', NUMBERS.showFr],
    ['pt', NUMBERS.showPt],
    ['ar', NUMBERS.showAr],
    ['bn', NUMBERS.showBn],
    ['so', NUMBERS.showSo],
    ['hu', NUMBERS.showHu],
  ] as const)(
    'given a member whose language is %s texts SHOW with a slug, then the description arrives in that language',
    async ([locale, number], { task, onTestFinished }) => {
      const fixture = new SmsCommandFixture(task.id, onTestFinished);
      const phone = parsePhoneNumber(number);
      const member = await fixture.createPhoneOnlyAccount(phone);
      await setUserLocale({ authUserId: member.authUserId, locale });
      const name = `Park Funding ${locale} ${task.id}`;
      const { instanceProfileId, slug } = await fixture.createVotingInstance({
        owner: member,
        name,
        proposalTitles: [{ title: 'Crosswalk lighting', budget: 85_000 }],
      });
      await fixture.addMember(instanceProfileId, member);
      const t = new InngestTestEngine({ function: handleSMSCommand });

      const { result } = await t.execute({
        events: [
          smsInboundEvent({ from: phone, keyword: 'show', argument: slug }),
        ],
      });

      const expected = formatSmsDecisionInfo({
        locale,
        name,
        slug,
        phaseName: 'Voting',
        votingOpen: true,
        proposalCount: 1,
      });
      expect(result).toEqual({ message: 'decision sent' });
      expect(recordedSms.map((sms) => sms.body)).toEqual([expected]);
      expect(expected).not.toBe(
        formatSmsDecisionInfo({
          locale: 'en',
          name,
          slug,
          phaseName: 'Voting',
          votingOpen: true,
          proposalCount: 1,
        }),
      );
    },
  );

  it('given a member whose language is Spanish texts something empty, then the help arrives in Spanish', async ({
    task,
    onTestFinished,
  }) => {
    const fixture = new SmsCommandFixture(task.id, onTestFinished);
    const phone = parsePhoneNumber(NUMBERS.helpEs);
    const member = await fixture.createPhoneOnlyAccount(phone);
    await setUserLocale({ authUserId: member.authUserId, locale: 'es' });
    const t = new InngestTestEngine({ function: handleSMSCommand });

    const { result } = await t.execute({
      events: [smsInboundEvent({ from: phone, keyword: null, argument: null })],
    });

    expect(result).toEqual({ message: 'help sent' });
    expect(recordedSms.map((sms) => sms.body)).toEqual([
      'No entendimos tu mensaje. Envia SHOW para ver tus decisiones, o SHOW y el nombre de una decision, por ejemplo SHOW columbus.\nResponde STOP para darte de baja.',
    ]);
  });

  it('given a member texts INFO-HELP, then one reply names every command', async ({
    task,
    onTestFinished,
  }) => {
    const fixture = new SmsCommandFixture(task.id, onTestFinished);
    const phone = parsePhoneNumber(NUMBERS.infoHelp);
    await fixture.createPhoneOnlyAccount(phone);
    const t = new InngestTestEngine({ function: handleSMSCommand });

    const { result } = await t.execute({
      events: [smsInboundEvent({ from: phone, keyword: 'info-help' })],
    });

    expect(result).toEqual({ message: 'command list sent' });
    expect(recordedSms).toHaveLength(1);
    const [body] = recordedSms.map((sms) => sms.body);
    for (const keyword of SMS_KEYWORDS) {
      expect(body).toContain(keyword.toUpperCase());
    }
    expect(body!.length).toBeLessThanOrEqual(SMS_MAX_BODY_LENGTH);
  });

  it('given a member texts SHOW and the slug of a decision still taking submissions, then they are told voting is closed', async ({
    task,
    onTestFinished,
  }) => {
    const fixture = new SmsCommandFixture(task.id, onTestFinished);
    const phone = parsePhoneNumber(NUMBERS.submitting);
    const member = await fixture.createPhoneOnlyAccount(phone);
    const { instanceProfileId, slug } = await fixture.createVotingInstance({
      owner: member,
      name: `Bike Lanes ${task.id}`,
      proposalTitles: ['Fund the park'],
      currentPhaseId: 'submission',
    });
    await fixture.addMember(instanceProfileId, member);
    const t = new InngestTestEngine({ function: handleSMSCommand });

    const { result } = await t.execute({
      events: [
        smsInboundEvent({ from: phone, keyword: 'show', argument: slug }),
      ],
    });

    expect(result).toEqual({ message: 'decision sent' });
    expect(recordedSms.map((sms) => sms.body)).toEqual([
      `Bike Lanes ${task.id} (${slug}): Submission phase, voting closed, 1 proposal.`,
    ]);
  });

  it('given a member texts SHOW and a slug no decision has, then they are told it was not found', async ({
    task,
    onTestFinished,
  }) => {
    const fixture = new SmsCommandFixture(task.id, onTestFinished);
    const phone = parsePhoneNumber(NUMBERS.wrongSlug);
    await fixture.createPhoneOnlyAccount(phone);
    const t = new InngestTestEngine({ function: handleSMSCommand });

    const { result } = await t.execute({
      events: [
        smsInboundEvent({
          from: phone,
          keyword: 'show',
          argument: `no-such-decision-${task.id}`,
        }),
      ],
    });

    expect(result).toEqual({ message: 'decision not found' });
    expect(recordedSms.map((sms) => sms.body)).toEqual([
      `No decision named "no-such-decision-${task.id}" was found. Text SHOW to list your decisions.`,
    ]);
  });

  it('given a member texts SHOW followed by as much text as one message holds, then the not-found reply quotes a clipped name and still fits one message', async ({
    task,
    onTestFinished,
  }) => {
    const fixture = new SmsCommandFixture(task.id, onTestFinished);
    const phone = parsePhoneNumber(NUMBERS.longText);
    await fixture.createPhoneOnlyAccount(phone);
    const t = new InngestTestEngine({ function: handleSMSCommand });
    const argument = `${task.id}-`.padEnd(
      SMS_MAX_BODY_LENGTH - 'show '.length,
      'x',
    );

    const { result } = await t.execute({
      events: [
        smsInboundEvent({ from: phone, keyword: 'show', argument: argument }),
      ],
    });

    expect(result).toEqual({ message: 'decision not found' });
    const [body] = recordedSms.map((sms) => sms.body);
    expect(body).toMatch(
      /^No decision named ".+\.\.\." was found\. Text SHOW to list your decisions\.$/,
    );
    expect(body!.length).toBeLessThanOrEqual(SMS_MAX_BODY_LENGTH);
  });

  it('given a member texts SHOW and the slug of a decision they cannot read, then they are told it was not found, the same as a missing one', async ({
    task,
    onTestFinished,
  }) => {
    const fixture = new SmsCommandFixture(task.id, onTestFinished);
    const owner = await fixture.createPhoneOnlyAccount(
      parsePhoneNumber(NUMBERS.owner),
    );
    const outsiderPhone = parsePhoneNumber(NUMBERS.outsider);
    await fixture.createPhoneOnlyAccount(outsiderPhone);
    const { slug } = await fixture.createVotingInstance({
      owner,
      proposalTitles: ['Fund the park'],
    });
    const t = new InngestTestEngine({ function: handleSMSCommand });

    const { result } = await t.execute({
      events: [
        smsInboundEvent({
          from: outsiderPhone,
          keyword: 'show',
          argument: slug,
        }),
      ],
    });

    expect(result).toEqual({ message: 'decision not found' });
    expect(recordedSms.map((sms) => sms.body)).toEqual([
      `No decision named "${slug}" was found. Text SHOW to list your decisions.`,
    ]);
  });

  it('given a member texts something that is not a command, then they get the help text', async ({
    task,
    onTestFinished,
  }) => {
    const fixture = new SmsCommandFixture(task.id, onTestFinished);
    const phone = parsePhoneNumber(NUMBERS.chatter);
    await fixture.createPhoneOnlyAccount(phone);
    const t = new InngestTestEngine({ function: handleSMSCommand });

    const { result } = await t.execute({
      events: [smsInboundEvent({ from: phone, keyword: null, argument: null })],
    });

    expect(result).toEqual({ message: 'help sent' });
    expect(recordedSms.map((sms) => sms.body)).toEqual([
      formatSmsHelp({ onLine: false, locale: 'en' }),
    ]);
  });

  it('given a member with no language texts a menu digit, then the locale is stored and the confirmation arrives in that language', async ({
    task,
    onTestFinished,
  }) => {
    const fixture = new SmsCommandFixture(task.id, onTestFinished);
    const phone = parsePhoneNumber(NUMBERS.langPick);
    const account = await fixture.createPhoneOnlyAccount(phone);
    const t = new InngestTestEngine({ function: handleSMSCommand });

    const { result } = await t.execute({
      events: [
        smsInboundEvent({
          from: phone,
          keyword: null,
          argument: null,
          body: '3',
        }),
      ],
    });

    expect(result).toEqual({ message: 'language set' });
    expect(recordedSms.map((sms) => sms.body)).toEqual([
      formatSmsLanguageConfirmation('ar'),
    ]);
    await expect(
      getUserLocale({ authUserId: account.authUserId }),
    ).resolves.toBe('ar');
  });

  it('given a member who already chose a language, when they text another menu digit, then the language switches and the confirmation arrives in the new language', async ({
    task,
    onTestFinished,
  }) => {
    const fixture = new SmsCommandFixture(task.id, onTestFinished);
    const phone = parsePhoneNumber(NUMBERS.langAlready);
    const account = await fixture.createPhoneOnlyAccount(phone);
    await setUserLocale({ authUserId: account.authUserId, locale: 'ar' });
    const t = new InngestTestEngine({ function: handleSMSCommand });

    const { result } = await t.execute({
      events: [
        smsInboundEvent({
          from: phone,
          keyword: null,
          argument: null,
          body: '2',
        }),
      ],
    });

    expect(result).toEqual({ message: 'language set' });
    expect(recordedSms.map((sms) => sms.body)).toEqual([
      formatSmsLanguageConfirmation('es'),
    ]);
    await expect(
      getUserLocale({ authUserId: account.authUserId }),
    ).resolves.toBe('es');
  });

  it('given a member with a stored language, when they text LANGUAGE, then the numbered menu with 1 for English arrives and their choice stays', async ({
    task,
    onTestFinished,
  }) => {
    const fixture = new SmsCommandFixture(task.id, onTestFinished);
    const phone = parsePhoneNumber(NUMBERS.langMenu);
    const account = await fixture.createPhoneOnlyAccount(phone);
    await setUserLocale({ authUserId: account.authUserId, locale: 'es' });
    const t = new InngestTestEngine({ function: handleSMSCommand });

    const { result } = await t.execute({
      events: [
        smsInboundEvent({ from: phone, keyword: 'language', argument: null }),
      ],
    });

    expect(result).toEqual({ message: 'language menu sent' });
    expect(recordedSms.map((sms) => sms.body)).toEqual([
      formatSmsLanguageMenu('es'),
    ]);
    expect(recordedSms[0]?.body).toContain('1 English');
    await expect(
      getUserLocale({ authUserId: account.authUserId }),
    ).resolves.toBe('es');
  });

  it('given a member who already chose a language, when they text the digit of that same language, then the confirmation arrives again and the language stays', async ({
    task,
    onTestFinished,
  }) => {
    const fixture = new SmsCommandFixture(task.id, onTestFinished);
    const phone = parsePhoneNumber(NUMBERS.langSame);
    const account = await fixture.createPhoneOnlyAccount(phone);
    await setUserLocale({ authUserId: account.authUserId, locale: 'ar' });
    const t = new InngestTestEngine({ function: handleSMSCommand });

    const { result } = await t.execute({
      events: [
        smsInboundEvent({
          from: phone,
          keyword: null,
          argument: null,
          body: '3',
        }),
      ],
    });

    expect(result).toEqual({ message: 'language set' });
    expect(recordedSms.map((sms) => sms.body)).toEqual([
      formatSmsLanguageConfirmation('ar'),
    ]);
    await expect(
      getUserLocale({ authUserId: account.authUserId }),
    ).resolves.toBe('ar');
  });

  it('given a member of no decision texts SHOW alone, then they are told they are in no decision yet', async ({
    task,
    onTestFinished,
  }) => {
    const fixture = new SmsCommandFixture(task.id, onTestFinished);
    const phone = parsePhoneNumber(NUMBERS.bareInfo);
    await fixture.createPhoneOnlyAccount(phone);
    const t = new InngestTestEngine({ function: handleSMSCommand });

    const { result } = await t.execute({
      events: [
        smsInboundEvent({ from: phone, keyword: 'show', argument: null }),
      ],
    });

    expect(result).toEqual({ message: 'decisions sent', count: 0 });
    expect(recordedSms.map((sms) => sms.body)).toEqual([
      'You are not a participant in any decision yet.',
    ]);
  });

  it('given a member of two decisions texts SHOW alone, then they get both by name and slug with the one open for voting first', async ({
    task,
    onTestFinished,
  }) => {
    const fixture = new SmsCommandFixture(task.id, onTestFinished);
    const phone = parsePhoneNumber(NUMBERS.lister);
    const member = await fixture.createPhoneOnlyAccount(phone);
    const submitting = await fixture.createVotingInstance({
      owner: member,
      proposalTitles: [],
      name: `Bike Lanes ${task.id}`,
      currentPhaseId: 'submission',
    });
    const voting = await fixture.createVotingInstance({
      owner: member,
      proposalTitles: ['Fund the park'],
      name: `Park Funding ${task.id}`,
    });
    await fixture.addMember(submitting.instanceProfileId, member);
    await fixture.addMember(voting.instanceProfileId, member);
    const t = new InngestTestEngine({ function: handleSMSCommand });

    const { result } = await t.execute({
      events: [
        smsInboundEvent({ from: phone, keyword: 'show', argument: null }),
      ],
    });

    expect(result).toEqual({ message: 'decisions sent', count: 2 });
    expect(recordedSms.map((sms) => sms.body)).toEqual([
      [
        'Your decisions:',
        `Park Funding ${task.id} (voting open) - SHOW ${voting.slug}`,
        `Bike Lanes ${task.id} - SHOW ${submitting.slug}`,
      ].join('\n'),
    ]);
  });

  it('given a text that is only digits from a confirmed account, then it is read as proposal codes rather than a signup code, and with no decision known the member is told to text PROPOSALS first', async ({
    task,
    onTestFinished,
  }) => {
    const fixture = new SmsCommandFixture(task.id, onTestFinished);
    const phone = parsePhoneNumber(NUMBERS.codeReply);
    await fixture.createPhoneOnlyAccount(phone);
    const t = new InngestTestEngine({ function: handleSMSCommand });

    const { result } = await t.execute({
      events: [
        smsInboundEvent({
          from: phone,
          keyword: null,
          argument: null,
          code: '123456',
          body: '123456',
        }),
      ],
    });

    expect(result).toEqual({ message: 'ballot needs a decision' });
    expect(recordedSms.map((sms) => sms.body)).toEqual([
      'Text PROPOSALS and a decision name first, then pick by number.',
    ]);
  });

  it('given a public decision the member never joined, when they text SHOW alone, then it is not listed, and SHOW with its slug still describes it', async ({
    task,
    onTestFinished,
  }) => {
    const fixture = new SmsCommandFixture(task.id, onTestFinished);
    const phone = parsePhoneNumber(NUMBERS.publicOnly);
    const member = await fixture.createPhoneOnlyAccount(phone);
    const { instanceProfileId, slug } = await fixture.createVotingInstance({
      owner: member,
      proposalTitles: ['Fund the park'],
      name: `Open Air ${task.id}`,
    });
    await fixture.makePublic(instanceProfileId);

    const list = await new InngestTestEngine({
      function: handleSMSCommand,
    }).execute({
      events: [
        smsInboundEvent({ from: phone, keyword: 'show', argument: null }),
      ],
    });
    const show = await new InngestTestEngine({
      function: handleSMSCommand,
    }).execute({
      events: [
        smsInboundEvent({ from: phone, keyword: 'show', argument: slug }),
      ],
    });

    expect(list.result).toEqual({ message: 'decisions sent', count: 0 });
    expect(show.result).toEqual({ message: 'decision sent' });
    expect(recordedSms.map((sms) => sms.body)).toEqual([
      'You are not a participant in any decision yet.',
      `Open Air ${task.id} (${slug}): Voting phase, voting open, 1 proposal.\nText VOTE ${slug} to register, or PROPOSALS ${slug} to browse.`,
    ]);
  });

  it('given the carrier refuses the reply because the number opted out, then the result says the reply was rejected and nothing else is sent', async ({
    task,
    onTestFinished,
  }) => {
    const fixture = new SmsCommandFixture(task.id, onTestFinished);
    const phone = parsePhoneNumber(NUMBERS.refused);
    await fixture.createPhoneOnlyAccount(phone);
    refuseSmsTo(phone, { reason: 'opted_out', retryable: false });
    const t = new InngestTestEngine({ function: handleSMSCommand });

    const { result } = await t.execute({
      events: [
        smsInboundEvent({ from: phone, keyword: 'show', argument: null }),
      ],
    });

    expect(result).toEqual({ message: 'reply rejected', reason: 'opted_out' });
    expect(recordedSms).toEqual([]);
  });

  it('given the sms-commands flag is off, when a member texts SHOW, then nothing is sent', async ({
    task,
    onTestFinished,
  }) => {
    const fixture = new SmsCommandFixture(task.id, onTestFinished);
    const phone = parsePhoneNumber(NUMBERS.flagOff);
    await fixture.createPhoneOnlyAccount(phone);
    const t = new InngestTestEngine({ function: handleSMSCommand });

    const previous = process.env.NEXT_PUBLIC_E2E;
    delete process.env.NEXT_PUBLIC_E2E;
    try {
      const { result } = await t.execute({
        events: [
          smsInboundEvent({ from: phone, keyword: 'show', argument: null }),
        ],
      });

      expect(result).toEqual({ message: 'sms commands disabled' });
      expect(recordedSms).toEqual([]);
    } finally {
      process.env.NEXT_PUBLIC_E2E = previous;
    }
  });

  it('given a number with no account texts a command, then nothing is sent because the signup function owns unknown numbers', async ({
    onTestFinished,
  }) => {
    const phone = parsePhoneNumber(NUMBERS.stranger);
    onTestFinished(async () => {
      await db
        .delete(smsMessages)
        .where(eq(smsMessages.counterpartE164, phone));
    });
    const t = new InngestTestEngine({ function: handleSMSCommand });

    const { result } = await t.execute({
      events: [
        smsInboundEvent({ from: phone, keyword: 'show', argument: 'columbus' }),
      ],
    });

    expect(result).toEqual({ message: 'unknown number, skipped' });
    expect(recordedSms).toEqual([]);
  });

  it('given the webhook saw no account at receipt, when the account exists by the time the run executes, then the original text is still skipped', async ({
    task,
    onTestFinished,
  }) => {
    // The delayed original run and the signup replay must never both answer
    // one text. The at-receipt snapshot, not a live read, decides.
    const fixture = new SmsCommandFixture(task.id, onTestFinished);
    const phone = parsePhoneNumber('+15005550096');
    await fixture.createPhoneOnlyAccount(phone);
    const t = new InngestTestEngine({ function: handleSMSCommand });

    const { result } = await t.execute({
      events: [
        smsInboundEvent({
          from: phone,
          keyword: 'info-help',
          authUserId: null,
        }),
      ],
    });

    expect(result).toEqual({ message: 'unknown number, skipped' });
    expect(recordedSms).toEqual([]);
  });
});

describe('handleSMSCommand on a decision line', () => {
  it("given a confirmed non-member texts SHOW alone to a private decision's line, then they get their decision list and no slug leaks", async ({
    task,
    onTestFinished,
  }) => {
    const fixture = new SmsCommandFixture(task.id, onTestFinished);
    const phone = parsePhoneNumber(NUMBERS.lineStranger);
    const line = parsePhoneNumber(LINES.private);
    const stranger = await fixture.createPhoneOnlyAccount(phone);
    const owner = await fixture.createPhoneOnlyAccount(
      parsePhoneNumber(NUMBERS.linePrivateOwner),
    );
    const { instanceId, slug } = await fixture.createVotingInstance({
      owner,
      name: `Private Line Funding ${task.id}`,
      proposalTitles: ['Crosswalk lighting'],
    });
    void stranger;
    await fixture.bindLine(instanceId, line);
    const t = new InngestTestEngine({ function: handleSMSCommand });

    const { result } = await t.execute({
      events: [smsInboundEvent({ from: phone, to: line, keyword: 'show' })],
    });

    expect(result).toEqual({ message: 'decisions sent', count: 0 });
    expect(recordedSms).toEqual([
      expect.objectContaining({
        to: phone,
        body: 'You are not a participant in any decision yet.',
      }),
    ]);
    expect(recordedSms[0]!.body).not.toContain(slug);
  });

  it("given a member texts SHOW alone to a decision's own line, then that decision is described and the reply comes from the line", async ({
    task,
    onTestFinished,
  }) => {
    const fixture = new SmsCommandFixture(task.id, onTestFinished);
    const phone = parsePhoneNumber(NUMBERS.lineMember);
    const line = parsePhoneNumber(LINES.bare);
    const member = await fixture.createPhoneOnlyAccount(phone);
    const { instanceId, instanceProfileId, slug } =
      await fixture.createVotingInstance({
        owner: member,
        name: `Line Funding ${task.id}`,
        proposalTitles: ['Crosswalk lighting'],
      });
    await fixture.addMember(instanceProfileId, member);
    await fixture.bindLine(instanceId, line);
    const t = new InngestTestEngine({ function: handleSMSCommand });

    const { result } = await t.execute({
      events: [smsInboundEvent({ from: phone, to: line, keyword: 'show' })],
    });

    expect(result).toEqual({ message: 'decision sent' });
    expect(recordedSms).toEqual([
      expect.objectContaining({
        to: phone,
        from: line,
        body: `Line Funding ${task.id} (${slug}): Voting phase, voting open, 1 proposal.\nText VOTE ${slug} to register, or PROPOSALS ${slug} to browse.`,
      }),
    ]);
  });

  it("given a member of two decisions texts SHOW and the other decision's slug to a line, then the slug wins and the reply still comes from the line", async ({
    task,
    onTestFinished,
  }) => {
    const fixture = new SmsCommandFixture(task.id, onTestFinished);
    const phone = parsePhoneNumber(NUMBERS.lineSlugMember);
    const line = parsePhoneNumber(LINES.slug);
    const member = await fixture.createPhoneOnlyAccount(phone);
    const bound = await fixture.createVotingInstance({
      owner: member,
      name: `Bound ${task.id}`,
      proposalTitles: ['One'],
    });
    const other = await fixture.createVotingInstance({
      owner: member,
      name: `Other ${task.id}`,
      proposalTitles: ['Two', 'Three'],
    });
    await fixture.addMember(bound.instanceProfileId, member);
    await fixture.addMember(other.instanceProfileId, member);
    await fixture.bindLine(bound.instanceId, line);
    const t = new InngestTestEngine({ function: handleSMSCommand });

    const { result } = await t.execute({
      events: [
        smsInboundEvent({
          from: phone,
          to: line,
          keyword: 'show',
          argument: other.slug,
        }),
      ],
    });

    expect(result).toEqual({ message: 'decision sent' });
    expect(recordedSms).toEqual([
      expect.objectContaining({
        from: line,
        body: `Other ${task.id} (${other.slug}): Voting phase, voting open, 2 proposals.\nText VOTE ${other.slug} to register, or PROPOSALS ${other.slug} to browse.`,
      }),
    ]);
  });
  it('given a member of no decision texts SHOW alone to a number no decision owns, then they get the same reply as on the shared number and it names no from line', async ({
    task,
    onTestFinished,
  }) => {
    const fixture = new SmsCommandFixture(task.id, onTestFinished);
    const phone = parsePhoneNumber(NUMBERS.unboundLineMember);
    await fixture.createPhoneOnlyAccount(phone);
    const t = new InngestTestEngine({ function: handleSMSCommand });

    const { result } = await t.execute({
      events: [
        smsInboundEvent({ from: phone, to: LINES.unbound, keyword: 'show' }),
      ],
    });

    expect(result).toEqual({ message: 'decisions sent', count: 0 });
    expect(recordedSms).toEqual([
      expect.objectContaining({ to: phone, from: null }),
    ]);
  });
});

describe('handleSMSCommand registration over SMS', () => {
  const ATTESTATION = 'I affirm that I meet the eligibility requirements.';
  const INSIDE = [{ lat: 40.5, lng: -73.5 }];
  const OUTSIDE = [{ lat: 10, lng: 10 }];

  const seed = async (
    fixture: SmsCommandFixture,
    {
      phone,
      member: existingMember,
      line,
      name,
      withRule = true,
    }: {
      phone: string | null;
      member?: Awaited<ReturnType<SmsCommandFixture['createPhoneOnlyAccount']>>;
      line: string | null;
      name: string;
      withRule?: boolean;
    },
  ) => {
    const member =
      existingMember ??
      (await fixture.createPhoneOnlyAccount(parsePhoneNumber(phone!)));
    const { instanceId, instanceProfileId, slug } =
      await fixture.createVotingInstance({
        owner: member,
        name,
        proposalTitles: ['Crosswalk lighting'],
        ...(withRule
          ? { enrolment: { attestation: ATTESTATION, boundary: true } }
          : {}),
      });
    await fixture.addMember(instanceProfileId, member);
    const boundary = await fixture.createDistrict({
      profileId: instanceProfileId,
      name: `District 5 ${name}`,
    });
    if (line) {
      await fixture.bindLine(instanceId, parsePhoneNumber(line));
    }
    return { member, instanceId, slug, boundary };
  };

  const run = (event: ReturnType<typeof smsInboundEvent>) =>
    new InngestTestEngine({ function: handleSMSCommand }).execute({
      events: [event],
    });

  it('given a member texts VOTE to the line of a decision that requires registration, then they are welcomed and asked for their address, and a row waits for it', async ({
    task,
    onTestFinished,
  }) => {
    const fixture = new SmsCommandFixture(task.id, onTestFinished);
    const name = `Enrol Start ${task.id}`;
    const { member, instanceId } = await seed(fixture, {
      phone: NUMBERS.enrolStart,
      line: LINES.enrolStart,
      name,
    });

    const { result } = await run(
      smsInboundEvent({
        from: NUMBERS.enrolStart,
        to: LINES.enrolStart,
        keyword: 'vote',
      }),
    );

    expect(result).toEqual({ message: 'enrolment started' });
    expect(recordedSms.map((sms) => sms.body)).toEqual([
      `Welcome to ${name}.\nTwo quick steps to register: your address, then a short affirmation. No ID needed.\nWhat's your address?`,
    ]);
    await expect(
      findVoterEnrolment({
        processInstanceId: instanceId,
        authUserId: member.authUserId,
      }),
    ).resolves.toMatchObject({
      taxonomyTermId: null,
      enrolledAt: null,
    });
  });

  it('given a member with no language was asked for an address, when they text a menu digit, then the language wins and the enrolment still waits for the address', async ({
    task,
    onTestFinished,
  }) => {
    const fixture = new SmsCommandFixture(task.id, onTestFinished);
    const name = `Enrol Language ${task.id}`;
    const { member, instanceId } = await seed(fixture, {
      phone: NUMBERS.langEnrol,
      line: LINES.langEnrol,
      name,
    });
    await run(
      smsInboundEvent({
        from: NUMBERS.langEnrol,
        to: LINES.langEnrol,
        keyword: 'vote',
      }),
    );

    const { result } = await run(
      smsInboundEvent({
        from: NUMBERS.langEnrol,
        to: LINES.langEnrol,
        body: '2',
        messageSid: `SM-${task.id}-language`,
      }),
    );

    expect(result).toEqual({ message: 'language set' });
    expect(recordedSms.at(-1)?.body).toBe(formatSmsLanguageConfirmation('es'));
    await expect(
      getUserLocale({ authUserId: member.authUserId }),
    ).resolves.toBe('es');
    await expect(
      findVoterEnrolment({
        processInstanceId: instanceId,
        authUserId: member.authUserId,
      }),
    ).resolves.toMatchObject({
      taxonomyTermId: null,
      enrolledAt: null,
    });
  });

  it('given a member who already chose a language was asked for an address, when they text a menu digit, then the language switches and the enrolment still waits for the address', async ({
    task,
    onTestFinished,
  }) => {
    const fixture = new SmsCommandFixture(task.id, onTestFinished);
    const name = `Enrol Language Switch ${task.id}`;
    const { member, instanceId } = await seed(fixture, {
      phone: NUMBERS.langSwitchEnrol,
      line: LINES.langSwitchEnrol,
      name,
    });
    await setUserLocale({ authUserId: member.authUserId, locale: 'ar' });
    await run(
      smsInboundEvent({
        from: NUMBERS.langSwitchEnrol,
        to: LINES.langSwitchEnrol,
        keyword: 'vote',
      }),
    );

    const { result } = await run(
      smsInboundEvent({
        from: NUMBERS.langSwitchEnrol,
        to: LINES.langSwitchEnrol,
        body: '2',
        messageSid: `SM-${task.id}-language-switch`,
      }),
    );

    expect(result).toEqual({ message: 'language set' });
    expect(recordedSms.at(-1)?.body).toBe(formatSmsLanguageConfirmation('es'));
    await expect(
      getUserLocale({ authUserId: member.authUserId }),
    ).resolves.toBe('es');
    await expect(
      findVoterEnrolment({
        processInstanceId: instanceId,
        authUserId: member.authUserId,
      }),
    ).resolves.toMatchObject({
      taxonomyTermId: null,
      enrolledAt: null,
    });
  });

  it('given a member who was asked for an address texts one inside a district, then the district is confirmed with the attestation and the row waits for AGREE', async ({
    task,
    onTestFinished,
  }) => {
    const fixture = new SmsCommandFixture(task.id, onTestFinished);
    const name = `Enrol Address ${task.id}`;
    const { member, instanceId, boundary } = await seed(fixture, {
      phone: NUMBERS.enrolAddress,
      line: LINES.enrolAddress,
      name,
    });
    const address = `375 S High St ${task.id}`;
    memoryGeocoder.set(address, INSIDE);
    await run(
      smsInboundEvent({
        from: NUMBERS.enrolAddress,
        to: LINES.enrolAddress,
        keyword: 'vote',
      }),
    );

    const { result } = await run(
      smsInboundEvent({
        from: NUMBERS.enrolAddress,
        to: LINES.enrolAddress,
        body: address,
        messageSid: `SM-${task.id}-address`,
      }),
    );

    expect(result).toEqual({ message: 'address resolved' });
    expect(recordedSms.at(-1)?.body).toBe(
      `That's ${boundary.name}.\nReply AGREE to register for ${name}:\n"${ATTESTATION}"`,
    );
    await expect(
      findVoterEnrolment({
        processInstanceId: instanceId,
        authUserId: member.authUserId,
      }),
    ).resolves.toMatchObject({
      taxonomyTermId: boundary.taxonomyTermId,
      enrolledAt: null,
    });
  });

  it('given a member who was asked for an address texts one that geocodes to nothing, then they are asked to text it again and the row still waits for an address', async ({
    task,
    onTestFinished,
  }) => {
    const fixture = new SmsCommandFixture(task.id, onTestFinished);
    const { member, instanceId } = await seed(fixture, {
      phone: NUMBERS.enrolNotFound,
      line: LINES.enrolNotFound,
      name: `Enrol Not Found ${task.id}`,
    });
    await run(
      smsInboundEvent({
        from: NUMBERS.enrolNotFound,
        to: LINES.enrolNotFound,
        keyword: 'vote',
      }),
    );

    const { result } = await run(
      smsInboundEvent({
        from: NUMBERS.enrolNotFound,
        to: LINES.enrolNotFound,
        body: `nowhere ${task.id}`,
        messageSid: `SM-${task.id}-nowhere`,
      }),
    );

    expect(result).toEqual({ message: 'address not found' });
    expect(recordedSms.at(-1)?.body).toBe(
      'That address was not found. Text it again with the street, city and ZIP.',
    );
    await expect(
      findVoterEnrolment({
        processInstanceId: instanceId,
        authUserId: member.authUserId,
      }),
    ).resolves.toMatchObject({
      taxonomyTermId: null,
      enrolledAt: null,
    });
  });

  it('given a member who was asked for an address texts one outside every district, then they are told so and the row still waits for an address', async ({
    task,
    onTestFinished,
  }) => {
    const fixture = new SmsCommandFixture(task.id, onTestFinished);
    const name = `Enrol Outside ${task.id}`;
    await seed(fixture, {
      phone: NUMBERS.enrolOutside,
      line: LINES.enrolOutside,
      name,
    });
    const address = `far away ${task.id}`;
    memoryGeocoder.set(address, OUTSIDE);
    await run(
      smsInboundEvent({
        from: NUMBERS.enrolOutside,
        to: LINES.enrolOutside,
        keyword: 'vote',
      }),
    );

    const { result } = await run(
      smsInboundEvent({
        from: NUMBERS.enrolOutside,
        to: LINES.enrolOutside,
        body: address,
        messageSid: `SM-${task.id}-outside`,
      }),
    );

    expect(result).toEqual({ message: 'address outside' });
    expect(recordedSms.at(-1)?.body).toBe(
      `That address is outside the districts of ${name}, so you cannot register for it. Text SHOW to see your other decisions.`,
    );
  });

  it('given the geocoder is down, when the voter texts their address, then the reply says to try again rather than blaming the address', async ({
    task,
    onTestFinished,
  }) => {
    const fixture = new SmsCommandFixture(task.id, onTestFinished);
    const name = `Enrol Down ${task.id}`;
    await seed(fixture, {
      phone: NUMBERS.enrolDown,
      line: LINES.enrolDown,
      name,
    });
    const address = `375 S High St ${task.id}`;
    memoryGeocoder.fail(address);
    await run(
      smsInboundEvent({
        from: NUMBERS.enrolDown,
        to: LINES.enrolDown,
        keyword: 'vote',
      }),
    );

    const { result } = await run(
      smsInboundEvent({
        from: NUMBERS.enrolDown,
        to: LINES.enrolDown,
        body: address,
        messageSid: `SM-${task.id}-down`,
      }),
    );

    expect(result).toEqual({ message: 'address lookup failed' });
    expect(recordedSms.at(-1)?.body).toBe(
      'The address lookup is not working right now. Text your address again in a few minutes.',
    );
  });

  it('given pending registrations on two decisions, when the voter texts an address on the other line, then the reply names which decision the address registered', async ({
    task,
    onTestFinished,
  }) => {
    const fixture = new SmsCommandFixture(task.id, onTestFinished);
    const nameB = `Enrol Two B ${task.id}`;
    const { member, instanceId: instanceA } = await seed(fixture, {
      phone: NUMBERS.enrolTwoLines,
      line: LINES.enrolTwoA,
      name: `Enrol Two A ${task.id}`,
    });
    const { instanceId: instanceB } = await seed(fixture, {
      phone: null,
      member,
      line: LINES.enrolTwoB,
      name: nameB,
    });
    const address = `375 S High St ${task.id}`;
    memoryGeocoder.set(address, INSIDE);
    await run(
      smsInboundEvent({
        from: NUMBERS.enrolTwoLines,
        to: LINES.enrolTwoA,
        keyword: 'vote',
      }),
    );
    await run(
      smsInboundEvent({
        from: NUMBERS.enrolTwoLines,
        to: LINES.enrolTwoB,
        keyword: 'vote',
      }),
    );

    const { result } = await run(
      smsInboundEvent({
        from: NUMBERS.enrolTwoLines,
        to: LINES.enrolTwoA,
        body: address,
        messageSid: `SM-${task.id}-two-lines`,
      }),
    );

    expect(result).toEqual({ message: 'address resolved' });
    expect(recordedSms.at(-1)?.body).toContain(`register for ${nameB}`);
    await expect(
      findVoterEnrolment({
        processInstanceId: instanceB,
        authUserId: member.authUserId,
      }),
    ).resolves.toMatchObject({ taxonomyTermId: expect.any(String) });
    await expect(
      findVoterEnrolment({
        processInstanceId: instanceA,
        authUserId: member.authUserId,
      }),
    ).resolves.toMatchObject({ taxonomyTermId: null });
  });

  it('given a member who was sent the attestation texts AGREE, then they are registered and the row is enrolled', async ({
    task,
    onTestFinished,
  }) => {
    const fixture = new SmsCommandFixture(task.id, onTestFinished);
    const name = `Enrol Agree ${task.id}`;
    const { member, instanceId } = await seed(fixture, {
      phone: NUMBERS.enrolAgree,
      line: LINES.enrolAgree,
      name,
    });
    const address = `375 S High St ${task.id}`;
    memoryGeocoder.set(address, INSIDE);
    await run(
      smsInboundEvent({
        from: NUMBERS.enrolAgree,
        to: LINES.enrolAgree,
        keyword: 'vote',
      }),
    );
    await run(
      smsInboundEvent({
        from: NUMBERS.enrolAgree,
        to: LINES.enrolAgree,
        body: address,
        messageSid: `SM-${task.id}-address`,
      }),
    );

    const { result } = await run(
      smsInboundEvent({
        from: NUMBERS.enrolAgree,
        to: LINES.enrolAgree,
        keyword: 'agree',
      }),
    );

    expect(result).toEqual({ message: 'enrolled' });
    expect(recordedSms.at(-1)?.body).toBe(
      `You're registered to vote in ${name}. Text PROPOSALS to browse the ballot.`,
    );
    const row = await findVoterEnrolment({
      processInstanceId: instanceId,
      authUserId: member.authUserId,
    });
    expect(row?.enrolledAt).not.toBeNull();
  });

  it('given a voter removed from the decision after starting registration texts AGREE, membership deleted by raw delete, then nothing is affirmed and no attestation is revealed', async ({
    task,
    onTestFinished,
  }) => {
    const fixture = new SmsCommandFixture(task.id, onTestFinished);
    const name = `Agree Removed ${task.id}`;
    const { member, instanceId } = await seed(fixture, {
      phone: NUMBERS.agreeRemoved,
      line: LINES.agreeRemoved,
      name,
    });
    const address = `375 S High St ${task.id}`;
    memoryGeocoder.set(address, INSIDE);
    await run(
      smsInboundEvent({
        from: NUMBERS.agreeRemoved,
        to: LINES.agreeRemoved,
        keyword: 'vote',
      }),
    );
    await run(
      smsInboundEvent({
        from: NUMBERS.agreeRemoved,
        to: LINES.agreeRemoved,
        body: address,
        messageSid: `SM-${task.id}-removed-address`,
      }),
    );

    const [instance] = await db
      .select({ profileId: processInstances.profileId })
      .from(processInstances)
      .where(eq(processInstances.id, instanceId));
    await db
      .delete(profileUsers)
      .where(
        and(
          eq(profileUsers.profileId, instance!.profileId!),
          eq(profileUsers.authUserId, member.authUserId),
        ),
      );

    const { result } = await run(
      smsInboundEvent({
        from: NUMBERS.agreeRemoved,
        to: LINES.agreeRemoved,
        keyword: 'agree',
      }),
    );

    expect(result).toEqual({ message: 'nothing to affirm' });
    expect(recordedSms.at(-1)?.body).toBe(
      'There is nothing to affirm. Text VOTE and a decision name to register.',
    );
    const row = await findVoterEnrolment({
      processInstanceId: instanceId,
      authUserId: member.authUserId,
    });
    expect(row?.enrolledAt ?? null).toBeNull();
  });

  it('given the decision was cancelled after the attestation was sent, status planted by raw update, when the voter texts AGREE, then nothing is affirmed', async ({
    task,
    onTestFinished,
  }) => {
    const fixture = new SmsCommandFixture(task.id, onTestFinished);
    const name = `Agree Closed ${task.id}`;
    const { member, instanceId } = await seed(fixture, {
      phone: NUMBERS.agreeClosed,
      line: LINES.agreeClosed,
      name,
    });
    const address = `375 S High St ${task.id}`;
    memoryGeocoder.set(address, INSIDE);
    await run(
      smsInboundEvent({
        from: NUMBERS.agreeClosed,
        to: LINES.agreeClosed,
        keyword: 'vote',
      }),
    );
    const resolved = await run(
      smsInboundEvent({
        from: NUMBERS.agreeClosed,
        to: LINES.agreeClosed,
        body: address,
        messageSid: `SM-${task.id}-closed-address`,
      }),
    );
    expect(resolved.result).toEqual({ message: 'address resolved' });
    await db
      .update(processInstances)
      .set({ status: ProcessStatus.CANCELLED })
      .where(eq(processInstances.id, instanceId));

    const { result } = await run(
      smsInboundEvent({
        from: NUMBERS.agreeClosed,
        to: LINES.agreeClosed,
        keyword: 'agree',
      }),
    );

    expect(result).toEqual({ message: 'nothing to affirm' });
    const row = await findVoterEnrolment({
      processInstanceId: instanceId,
      authUserId: member.authUserId,
    });
    expect(row?.enrolledAt ?? null).toBeNull();
  });

  it('given a member with no registration in progress texts AGREE, then they are told there is nothing to affirm', async ({
    task,
    onTestFinished,
  }) => {
    const fixture = new SmsCommandFixture(task.id, onTestFinished);
    await seed(fixture, {
      phone: NUMBERS.agreeNothing,
      line: null,
      name: `Agree Nothing ${task.id}`,
    });

    const { result } = await run(
      smsInboundEvent({ from: NUMBERS.agreeNothing, keyword: 'agree' }),
    );

    expect(result).toEqual({ message: 'nothing to affirm' });
    expect(recordedSms.map((sms) => sms.body)).toEqual([
      'There is nothing to affirm. Text VOTE and a decision name to register.',
    ]);
  });

  it('given a member texts VOTE and the slug of a decision with no registration step, then they are told none is needed', async ({
    task,
    onTestFinished,
  }) => {
    const fixture = new SmsCommandFixture(task.id, onTestFinished);
    const name = `Vote No Rule ${task.id}`;
    const { slug } = await seed(fixture, {
      phone: NUMBERS.voteNoRule,
      line: null,
      name,
      withRule: false,
    });

    const { result } = await run(
      smsInboundEvent({
        from: NUMBERS.voteNoRule,
        keyword: 'vote',
        argument: slug,
      }),
    );

    expect(result).toEqual({ message: 'no enrolment needed' });
    expect(recordedSms.map((sms) => sms.body)).toEqual([
      `No registration is needed for ${name}. Voting is open. Text PROPOSALS ${slug} to browse the ballot.`,
    ]);
  });

  it('given a member with no registration in progress texts free text, then they get the help reply as before', async ({
    task,
    onTestFinished,
  }) => {
    const fixture = new SmsCommandFixture(task.id, onTestFinished);
    await seed(fixture, {
      phone: NUMBERS.freeNothing,
      line: null,
      name: `Free Nothing ${task.id}`,
    });

    const { result } = await run(
      smsInboundEvent({
        from: NUMBERS.freeNothing,
        body: 'hello there',
        messageSid: `SM-${task.id}-hello`,
      }),
    );

    expect(result).toEqual({ message: 'help sent' });
    expect(recordedSms.map((sms) => sms.body)).toEqual([
      formatSmsHelp({ onLine: false, locale: 'en' }),
    ]);
  });

  it("given a member texts free text to a decision's line, then the help reply names the ballot commands", async ({
    task,
    onTestFinished,
  }) => {
    const fixture = new SmsCommandFixture(task.id, onTestFinished);
    await seed(fixture, {
      phone: NUMBERS.freeLine,
      line: LINES.freeLine,
      name: `Free Line ${task.id}`,
    });

    const { result } = await run(
      smsInboundEvent({
        from: NUMBERS.freeLine,
        to: LINES.freeLine,
        body: 'hello there',
        messageSid: `SM-${task.id}-free-line`,
      }),
    );

    expect(result).toEqual({ message: 'help sent' });
    expect(recordedSms.map((sms) => sms.body)).toEqual([
      formatSmsHelp({ onLine: true, locale: 'en' }),
    ]);
  });

  it('given a member texts VOTE alone to the shared number, then they are asked for a decision name', async ({
    task,
    onTestFinished,
  }) => {
    const fixture = new SmsCommandFixture(task.id, onTestFinished);
    await seed(fixture, {
      phone: NUMBERS.voteNoSlug,
      line: null,
      name: `Vote No Slug ${task.id}`,
    });

    const { result } = await run(
      smsInboundEvent({ from: NUMBERS.voteNoSlug, keyword: 'vote' }),
    );

    expect(result).toEqual({ message: 'vote needs a decision' });
    expect(recordedSms.map((sms) => sms.body)).toEqual([
      'Text VOTE and a decision name, for example VOTE columbus.',
    ]);
  });

  it("given a registered member whose decision's attestation was rewritten, when they text VOTE, then they are still registered because enrolment records only the time", async ({
    task,
    onTestFinished,
  }) => {
    const fixture = new SmsCommandFixture(task.id, onTestFinished);
    const name = `Enrol Rewrite ${task.id}`;
    const member = await fixture.createPhoneOnlyAccount(
      parsePhoneNumber(NUMBERS.enrolRewrite),
    );
    const { instanceId, instanceProfileId } =
      await fixture.createVotingInstance({
        owner: member,
        name,
        proposalTitles: ['Crosswalk lighting'],
        enrolment: { attestation: ATTESTATION, boundary: true },
        ownerIsAdmin: true,
      });
    await fixture.createDistrict({
      profileId: instanceProfileId,
      name: `District 5 ${name}`,
    });
    await fixture.bindLine(instanceId, parsePhoneNumber(LINES.enrolRewrite));
    const address = `375 S High St ${task.id}`;
    memoryGeocoder.set(address, INSIDE);
    const text = (
      event: Omit<Parameters<typeof smsInboundEvent>[0], 'from' | 'to'>,
    ) =>
      run(
        smsInboundEvent({
          from: NUMBERS.enrolRewrite,
          to: LINES.enrolRewrite,
          ...event,
        }),
      );
    await text({ keyword: 'vote' });
    await text({ body: address, messageSid: `SM-${task.id}-address` });
    await text({ keyword: 'agree', messageSid: `SM-${task.id}-agree` });
    await fixture.rewriteAttestation({
      instanceId,
      owner: member,
      attestation: `I affirm the rewritten requirements ${task.id}.`,
    });

    const again = await text({
      keyword: 'vote',
      messageSid: `SM-${task.id}-vote-again`,
    });

    expect(again.result).toEqual({ message: 'already enrolled' });
    expect(recordedSms.at(-1)?.body).toBe(
      `You're registered to vote in ${name}. Text PROPOSALS to browse the ballot.`,
    );
    const row = await findVoterEnrolment({
      processInstanceId: instanceId,
      authUserId: member.authUserId,
    });
    expect(row?.enrolledAt).not.toBeNull();
  });

  it("given a member asked for an address by one decision, when they text VOTE and another decision's slug to the first one's line and then an address, then the address registers them for the decision they named", async ({
    task,
    onTestFinished,
  }) => {
    const fixture = new SmsCommandFixture(task.id, onTestFinished);
    const first = await seed(fixture, {
      phone: NUMBERS.enrolSwitch,
      line: LINES.enrolSwitch,
      name: `Enrol First ${task.id}`,
    });
    const other = await fixture.createVotingInstance({
      owner: first.member,
      name: `Enrol Other ${task.id}`,
      proposalTitles: ['Bike racks'],
      enrolment: { attestation: ATTESTATION, boundary: true },
    });
    await fixture.addMember(other.instanceProfileId, first.member);
    const otherDistrict = await fixture.createDistrict({
      profileId: other.instanceProfileId,
      name: `Other District ${task.id}`,
    });
    const address = `375 S High St ${task.id}`;
    memoryGeocoder.set(address, INSIDE);
    const text = (
      event: Omit<Parameters<typeof smsInboundEvent>[0], 'from' | 'to'>,
    ) =>
      run(
        smsInboundEvent({
          from: NUMBERS.enrolSwitch,
          to: LINES.enrolSwitch,
          ...event,
        }),
      );
    await text({ keyword: 'vote' });

    await text({
      keyword: 'vote',
      argument: other.slug,
      messageSid: `SM-${task.id}-vote-other`,
    });
    const { result } = await text({
      body: address,
      messageSid: `SM-${task.id}-address`,
    });

    expect(result).toEqual({ message: 'address resolved' });
    await expect(
      findVoterEnrolment({
        processInstanceId: other.instanceId,
        authUserId: first.member.authUserId,
      }),
    ).resolves.toMatchObject({
      taxonomyTermId: otherDistrict.taxonomyTermId,
      enrolledAt: null,
    });
    await expect(
      findVoterEnrolment({
        processInstanceId: first.instanceId,
        authUserId: first.member.authUserId,
      }),
    ).resolves.toMatchObject({
      taxonomyTermId: null,
      enrolledAt: null,
    });
  });
});

describe('handleSMSCommand browsing the ballot', () => {
  const PROPOSALS = [
    { title: 'Crosswalk lighting', budget: 85_000 },
    { title: 'Bike lane', budget: 310_000 },
    { title: 'Speed humps', budget: 45_000 },
    { title: 'Bus shelters', budget: 60_000 },
    { title: 'Alley lighting', budget: 120_000 },
    { title: 'Tree planting', budget: 150_000 },
  ];
  const FIRST_PAGE_LINES = [
    '101 Crosswalk lighting ($85,000)',
    '102 Bike lane ($310,000)',
    '103 Speed humps ($45,000)',
    '104 Bus shelters ($60,000)',
    '105 Alley lighting ($120,000)',
  ];

  const seed = async (
    fixture: SmsCommandFixture,
    {
      phone,
      line,
      name,
      enrolment,
      currentPhaseId,
    }: {
      phone: string;
      line: string | null;
      name: string;
      enrolment?: { attestation: string; boundary: boolean };
      currentPhaseId?: string;
    },
  ) => {
    const member = await fixture.createPhoneOnlyAccount(
      parsePhoneNumber(phone),
    );
    const { instanceId, instanceProfileId, slug } =
      await fixture.createVotingInstance({
        owner: member,
        name,
        proposalTitles: PROPOSALS,
        ...(enrolment ? { enrolment } : {}),
        ...(currentPhaseId ? { currentPhaseId } : {}),
      });
    await fixture.addMember(instanceProfileId, member);
    if (line) {
      await fixture.bindLine(instanceId, parsePhoneNumber(line));
    }
    return { member, instanceId, slug };
  };

  const run = (event: ReturnType<typeof smsInboundEvent>) =>
    new InngestTestEngine({ function: handleSMSCommand }).execute({
      events: [event],
    });

  it('given a member texts PROPOSALS to the line of a decision with six proposals, then the first five arrive with codes and costs and a MORE footer', async ({
    task,
    onTestFinished,
  }) => {
    const fixture = new SmsCommandFixture(task.id, onTestFinished);
    const name = `Browse First ${task.id}`;
    await seed(fixture, {
      phone: NUMBERS.browseFirst,
      line: LINES.browseFirst,
      name,
    });

    const { result } = await run(
      smsInboundEvent({
        from: NUMBERS.browseFirst,
        to: LINES.browseFirst,
        keyword: 'proposals',
      }),
    );

    expect(result).toEqual({ message: 'ballot page sent' });
    expect(recordedSms.map((sms) => sms.body)).toEqual([
      [
        `${name} has 6 proposals. First 5:`,
        ...FIRST_PAGE_LINES,
        "Text a proposal's number to add it to your ballot. Reply MORE for the next 5, or INFO and a number for details.",
      ].join('\n'),
    ]);
  });

  it('given a member has seen the first page, when they text MORE, then the last proposal arrives and the footer no longer offers MORE', async ({
    task,
    onTestFinished,
  }) => {
    const fixture = new SmsCommandFixture(task.id, onTestFinished);
    await seed(fixture, {
      phone: NUMBERS.browseMore,
      line: LINES.browseMore,
      name: `Browse More ${task.id}`,
    });
    await run(
      smsInboundEvent({
        from: NUMBERS.browseMore,
        to: LINES.browseMore,
        keyword: 'proposals',
      }),
    );

    const { result } = await run(
      smsInboundEvent({
        from: NUMBERS.browseMore,
        to: LINES.browseMore,
        keyword: 'more',
      }),
    );

    expect(result).toEqual({ message: 'next ballot page sent' });
    expect(recordedSms.at(-1)?.body).toBe(
      "Next 1:\n106 Tree planting ($150,000)\nText a proposal's number to add it to your ballot, or INFO and a number for details.",
    );
  });

  it('given a member who has not browsed texts MORE, then they are told to text PROPOSALS first', async ({
    task,
    onTestFinished,
  }) => {
    const fixture = new SmsCommandFixture(task.id, onTestFinished);
    await seed(fixture, {
      phone: NUMBERS.browseNoCursor,
      line: null,
      name: `Browse No Cursor ${task.id}`,
    });

    const { result } = await run(
      smsInboundEvent({ from: NUMBERS.browseNoCursor, keyword: 'more' }),
    );

    expect(result).toEqual({ message: 'browse not started' });
    expect(recordedSms.map((sms) => sms.body)).toEqual([
      'Text PROPOSALS to start browsing.',
    ]);
  });

  it('given a member texts INFO and a code on the line, then that proposal arrives with its cost and summary', async ({
    task,
    onTestFinished,
  }) => {
    const fixture = new SmsCommandFixture(task.id, onTestFinished);
    await seed(fixture, {
      phone: NUMBERS.infoFound,
      line: LINES.infoFound,
      name: `Info Found ${task.id}`,
    });

    const { result } = await run(
      smsInboundEvent({
        from: NUMBERS.infoFound,
        to: LINES.infoFound,
        keyword: 'info',
        argument: '101',
      }),
    );

    expect(result).toEqual({ message: 'proposal info sent' });
    expect(recordedSms.map((sms) => sms.body)).toEqual([
      '101 "Crosswalk lighting" ($85,000)\nNo summary.\nText 101 to add it to your ballot.',
    ]);
  });

  it('given a member texts INFO and a code no proposal has, then they are told it is not on their ballot', async ({
    task,
    onTestFinished,
  }) => {
    const fixture = new SmsCommandFixture(task.id, onTestFinished);
    await seed(fixture, {
      phone: NUMBERS.infoUnknown,
      line: LINES.infoUnknown,
      name: `Info Unknown ${task.id}`,
    });

    const { result } = await run(
      smsInboundEvent({
        from: NUMBERS.infoUnknown,
        to: LINES.infoUnknown,
        keyword: 'info',
        argument: '999',
      }),
    );

    expect(result).toEqual({ message: 'proposal not on ballot' });
    expect(recordedSms.map((sms) => sms.body)).toEqual([
      'No proposal with number 999 is on your ballot. Text PROPOSALS to browse the ballot.',
    ]);
  });

  it('given a decision that requires registration, when an unregistered member texts PROPOSALS, then they are told to text VOTE first', async ({
    task,
    onTestFinished,
  }) => {
    const fixture = new SmsCommandFixture(task.id, onTestFinished);
    const name = `Browse Unenrolled ${task.id}`;
    await seed(fixture, {
      phone: NUMBERS.browseUnenrolled,
      line: LINES.browseUnenrolled,
      name,
      enrolment: { attestation: 'I affirm.', boundary: false },
    });

    const { result } = await run(
      smsInboundEvent({
        from: NUMBERS.browseUnenrolled,
        to: LINES.browseUnenrolled,
        keyword: 'proposals',
      }),
    );

    expect(result).toEqual({ message: 'register first' });
    expect(recordedSms.map((sms) => sms.body)).toEqual([
      `Text VOTE to register for ${name} before browsing its proposals.`,
    ]);
  });

  it('given the carrier refuses the first page, when a member texts PROPOSALS, then no cursor is saved so the page is not skipped later', async ({
    task,
    onTestFinished,
  }) => {
    const fixture = new SmsCommandFixture(task.id, onTestFinished);
    const { instanceId } = await seed(fixture, {
      phone: NUMBERS.browseRejected,
      line: LINES.browseRejected,
      name: `Browse Rejected ${task.id}`,
    });
    refuseSmsTo(parsePhoneNumber(NUMBERS.browseRejected), {
      reason: 'opted_out',
      retryable: false,
    });

    const { result } = await run(
      smsInboundEvent({
        from: NUMBERS.browseRejected,
        to: LINES.browseRejected,
        keyword: 'proposals',
      }),
    );

    expect(result).toMatchObject({ message: 'reply rejected' });
    await expect(
      db.query.decisionChatSessions.findFirst({
        where: { processInstanceId: instanceId },
        columns: { pageCursor: true },
      }),
    ).resolves.toMatchObject({ pageCursor: null });
  });

  it('given a decision still taking submissions, when a member texts PROPOSALS, then they are told voting is not open', async ({
    task,
    onTestFinished,
  }) => {
    const fixture = new SmsCommandFixture(task.id, onTestFinished);
    const name = `Browse Closed ${task.id}`;
    await seed(fixture, {
      phone: NUMBERS.browseClosed,
      line: LINES.browseClosed,
      name,
      currentPhaseId: 'submission',
    });

    const { result } = await run(
      smsInboundEvent({
        from: NUMBERS.browseClosed,
        to: LINES.browseClosed,
        keyword: 'proposals',
      }),
    );

    expect(result).toEqual({ message: 'voting closed' });
    expect(recordedSms.map((sms) => sms.body)).toEqual([
      `Voting is not open for ${name}. Text SHOW to see your decisions.`,
    ]);
  });
});

describe('handleSMSCommand building and casting the ballot', () => {
  beforeEach(() => {
    vi.spyOn(inngest, 'send').mockResolvedValue({ ids: [] });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const PROPOSALS = [
    { title: 'Crosswalk lighting', budget: 85_000 },
    { title: 'Bike lane', budget: 310_000 },
    { title: 'Speed humps', budget: 45_000 },
    { title: 'Bus shelters', budget: 60_000 },
    { title: 'Alley lighting', budget: 120_000 },
    { title: 'Tree planting', budget: 150_000 },
    { title: 'Main St resurfacing', budget: 950_000 },
  ];

  const seed = async (
    fixture: SmsCommandFixture,
    {
      phone,
      line,
      name,
      enrolment,
    }: {
      phone: string;
      line: string;
      name: string;
      enrolment?: { attestation: string; boundary: boolean };
    },
  ) => {
    const member = await fixture.createPhoneOnlyAccount(
      parsePhoneNumber(phone),
    );
    const { instanceId, instanceProfileId, slug } =
      await fixture.createVotingInstance({
        owner: member,
        name,
        proposalTitles: PROPOSALS,
        votingRules: {
          voterBudget: 1_000_000,
          maxVotesPerMember: 10,
          ranked: true,
        },
        ...(enrolment ? { enrolment } : {}),
      });
    await fixture.addMember(instanceProfileId, member);
    await fixture.bindLine(instanceId, parsePhoneNumber(line));
    return { member, instanceId, slug };
  };

  const readDraftPicks = async (
    instanceId: string,
  ): Promise<string[] | null> => {
    const draft = await db.query.decisionsVoteDrafts.findFirst({
      where: { processInstanceId: instanceId },
      columns: { id: true },
    });
    if (!draft) {
      return null;
    }
    const rows = await db
      .select({ proposalId: decisionsVoteDraftProposals.proposalId })
      .from(decisionsVoteDraftProposals)
      .where(eq(decisionsVoteDraftProposals.voteDraftId, draft.id))
      .orderBy(asc(decisionsVoteDraftProposals.rank));
    return rows.map((row) => row.proposalId);
  };

  const run = (event: ReturnType<typeof smsInboundEvent>) =>
    new InngestTestEngine({ function: handleSMSCommand }).execute({
      events: [event],
    });

  const text = (from: string, to: string, body: string) =>
    run(smsInboundEvent({ from, to, body, messageSid: `SM-${from}-${body}` }));

  const keyword = (
    from: string,
    to: string,
    kw: 'list' | 'done' | 'submit' | 'remove' | 'move',
    argument: string | null = null,
  ) =>
    run(
      smsInboundEvent({
        from,
        to,
        keyword: kw,
        argument,
        messageSid: `SM-${from}-${kw}-${argument ?? ''}`,
      }),
    );

  it("given a confirmed non-member texts a code to a private decision's line, then the reply is generic and names no decision", async ({
    task,
    onTestFinished,
  }) => {
    const fixture = new SmsCommandFixture(task.id, onTestFinished);
    const name = `Pick Stranger ${task.id}`;
    await seed(fixture, {
      phone: NUMBERS.pickOwnerOnly,
      line: LINES.pickStrangerEnrolment,
      name,
      enrolment: { attestation: 'I affirm.', boundary: false },
    });
    await fixture.createPhoneOnlyAccount(
      parsePhoneNumber(NUMBERS.pickStrangerEnrolment),
    );

    const { result } = await text(
      NUMBERS.pickStrangerEnrolment,
      LINES.pickStrangerEnrolment,
      '101',
    );

    expect(result).toEqual({ message: 'decision not found' });
    expect(recordedSms.map((sms) => sms.body)).toEqual([
      'That decision is not available to you. Text SHOW to list your decisions.',
    ]);
    expect(recordedSms[0]!.body).not.toContain(name);
  });

  it('given a member texts a code from the guide, then it becomes pick 1 with its cost, what is left and the next steps', async ({
    task,
    onTestFinished,
  }) => {
    const fixture = new SmsCommandFixture(task.id, onTestFinished);
    await seed(fixture, {
      phone: NUMBERS.pickFirst,
      line: LINES.pickFirst,
      name: `Pick First ${task.id}`,
    });

    const { result } = await text(NUMBERS.pickFirst, LINES.pickFirst, '101');

    expect(result).toEqual({ message: 'picks added' });
    expect(recordedSms.map((sms) => sms.body)).toEqual([
      'Pick 1: "Crosswalk lighting" ($85,000).\n$915,000 left.\nTo add another pick, text its number. Text PROPOSALS to browse, LIST to see your ballot, or DONE to review.',
    ]);
  });

  it('given a member texts two codes in one text after a first pick, then both are numbered and the remaining budget follows', async ({
    task,
    onTestFinished,
  }) => {
    const fixture = new SmsCommandFixture(task.id, onTestFinished);
    await seed(fixture, {
      phone: NUMBERS.pickTwo,
      line: LINES.pickTwo,
      name: `Pick Two ${task.id}`,
    });
    await text(NUMBERS.pickTwo, LINES.pickTwo, '101');

    const { result } = await text(NUMBERS.pickTwo, LINES.pickTwo, '102 103');

    expect(result).toEqual({ message: 'picks added' });
    expect(recordedSms.at(-1)?.body).toBe(
      'Pick 2: "Bike lane" ($310,000).\nPick 3: "Speed humps" ($45,000).\n$560,000 left.\nText another number, PROPOSALS to browse, or DONE to review.',
    );
  });

  it('given a pick that does not fit the remaining budget, then nothing is added and the member is told how to make room', async ({
    task,
    onTestFinished,
  }) => {
    const fixture = new SmsCommandFixture(task.id, onTestFinished);
    await seed(fixture, {
      phone: NUMBERS.pickOver,
      line: LINES.pickOver,
      name: `Pick Over ${task.id}`,
    });
    await text(NUMBERS.pickOver, LINES.pickOver, '101');

    const { result } = await text(NUMBERS.pickOver, LINES.pickOver, '107');

    expect(result).toEqual({ message: 'pick over budget' });
    expect(recordedSms.at(-1)?.body).toBe(
      '"Main St resurfacing" costs $950,000. You have $915,000 left.\nReply REMOVE plus a number to make room, or pick a smaller project.',
    );
    const { result: listed } = await keyword(
      NUMBERS.pickOver,
      LINES.pickOver,
      'list',
    );
    expect(listed).toEqual({ message: 'ballot sent' });
    expect(recordedSms.at(-1)?.body).toContain(
      '1. 101 Crosswalk lighting $85,000.',
    );
    expect(recordedSms.at(-1)?.body).not.toContain('Main St');
  });

  it('given two picks, when the member texts LIST, then the ballot is listed in order with its totals', async ({
    task,
    onTestFinished,
  }) => {
    const fixture = new SmsCommandFixture(task.id, onTestFinished);
    const name = `Pick List ${task.id}`;
    await seed(fixture, {
      phone: NUMBERS.pickList,
      line: LINES.pickList,
      name,
    });
    await text(NUMBERS.pickList, LINES.pickList, '101 102');

    const { result } = await keyword(NUMBERS.pickList, LINES.pickList, 'list');

    expect(result).toEqual({ message: 'ballot sent' });
    expect(recordedSms.at(-1)?.body).toBe(
      [
        `Your ${name} ballot:`,
        '1. 101 Crosswalk lighting $85,000.',
        '2. 102 Bike lane $310,000.',
        '$395,000 allocated, $605,000 unspent.',
        'Text DONE to review, or a number to add.',
      ].join('\n'),
    );
  });

  it('given a pick, when the member texts REMOVE and its code, then it leaves the ballot and the budget is restored', async ({
    task,
    onTestFinished,
  }) => {
    const fixture = new SmsCommandFixture(task.id, onTestFinished);
    await seed(fixture, {
      phone: NUMBERS.pickRemove,
      line: LINES.pickRemove,
      name: `Pick Remove ${task.id}`,
    });
    await text(NUMBERS.pickRemove, LINES.pickRemove, '101');

    const { result } = await keyword(
      NUMBERS.pickRemove,
      LINES.pickRemove,
      'remove',
      '101',
    );

    expect(result).toEqual({ message: 'pick removed' });
    expect(recordedSms.at(-1)?.body).toBe(
      'Removed "Crosswalk lighting". $1,000,000 left. Text a number to add, or DONE to review.',
    );
  });

  it('given two picks, when the member moves the second to position 1, then the ballot lists it first', async ({
    task,
    onTestFinished,
  }) => {
    const fixture = new SmsCommandFixture(task.id, onTestFinished);
    await seed(fixture, {
      phone: NUMBERS.pickMove,
      line: LINES.pickMove,
      name: `Pick Move ${task.id}`,
    });
    await text(NUMBERS.pickMove, LINES.pickMove, '101 102');

    const { result } = await keyword(
      NUMBERS.pickMove,
      LINES.pickMove,
      'move',
      '102 1',
    );

    expect(result).toEqual({ message: 'pick moved' });
    expect(recordedSms.at(-1)?.body).toBe(
      '"Bike lane" is now pick 1. Text LIST to see the new order.',
    );
    await keyword(NUMBERS.pickMove, LINES.pickMove, 'list');
    expect(recordedSms.at(-1)?.body).toContain(
      '1. 102 Bike lane $310,000.\n2. 101 Crosswalk lighting $85,000.',
    );
  });

  it('given three picks, when the member texts DONE, then the full ballot arrives with the ranking note and the SUBMIT prompt', async ({
    task,
    onTestFinished,
  }) => {
    const fixture = new SmsCommandFixture(task.id, onTestFinished);
    const name = `Pick Done ${task.id}`;
    await seed(fixture, {
      phone: NUMBERS.pickDone,
      line: LINES.pickDone,
      name,
    });
    await text(NUMBERS.pickDone, LINES.pickDone, '101 102 106');

    const { result } = await keyword(NUMBERS.pickDone, LINES.pickDone, 'done');

    expect(result).toEqual({ message: 'ballot reviewed' });
    expect(recordedSms.at(-1)?.body).toBe(
      [
        `Your ${name} ballot:`,
        '1. 101 Crosswalk lighting $85,000.',
        '2. 102 Bike lane $310,000.',
        '3. 106 Tree planting $150,000.',
        '$545,000 allocated, $455,000 unspent.',
        "Your order is your ranking: if a pick can't be funded, your support moves to your next choice.",
        'Reply SUBMIT to cast your ballot.',
      ].join('\n'),
    );
  });

  it('given a reviewed ballot, when the member texts SUBMIT, then the vote is cast in pick order, the draft is gone, and a second SUBMIT from the shared number says the ballot is already in', async ({
    task,
    onTestFinished,
  }) => {
    const fixture = new SmsCommandFixture(task.id, onTestFinished);
    const { member, instanceId } = await seed(fixture, {
      phone: NUMBERS.pickSubmit,
      line: LINES.pickSubmit,
      name: `Pick Submit ${task.id}`,
    });
    await text(NUMBERS.pickSubmit, LINES.pickSubmit, '102 101');
    mockCapture.mockClear();

    const { result } = await keyword(
      NUMBERS.pickSubmit,
      LINES.pickSubmit,
      'submit',
    );

    expect(result).toEqual({ message: 'ballot submitted' });
    expect(mockCapture).toHaveBeenCalledWith(
      expect.objectContaining({
        distinctId: member.authUserId,
        event: 'sms_vote_recorded',
        properties: expect.objectContaining({
          keyword: 'submit',
          decision_instance_id: instanceId,
        }),
      }),
    );
    expect(inngest.send).toHaveBeenCalledWith(
      expect.objectContaining({
        name: Events.voteSubmitted.name,
        data: expect.objectContaining({ processInstanceId: instanceId }),
      }),
    );
    expect(recordedSms.at(-1)?.body).toBe(
      "Congratulations - your ballot is in! One ballot per person, and your vote is never public. Text SHOW for this decision's status.",
    );
    const proposals = await db.query.proposals.findMany({
      where: { processInstanceId: instanceId },
      columns: { id: true, shortCode: true },
    });
    const idOf = (code: number) =>
      proposals.find((p) => p.shortCode === code)!.id;
    const submission = await db.query.decisionsVoteSubmissions.findFirst({
      where: { processInstanceId: instanceId },
      columns: { voteData: true },
    });
    expect(submission?.voteData.selections?.map((s) => s.proposalId)).toEqual([
      idOf(102),
      idOf(101),
    ]);
    await expect(readDraftPicks(instanceId)).resolves.toBeNull();

    const { result: again } = await run(
      smsInboundEvent({
        from: NUMBERS.pickSubmit,
        keyword: 'submit',
        messageSid: `SM-${task.id}-submit-again`,
      }),
    );
    expect(again).toEqual({ message: 'ballot already submitted' });
    expect(recordedSms.at(-1)?.body).toBe(
      'Your ballot is already in. One ballot per person. Text SHOW to see your other decisions.',
    );
    expect(
      mockCapture.mock.calls.filter(
        ([call]) => call.event === 'sms_vote_recorded',
      ),
    ).toHaveLength(1);
  });

  it("given a ballot browsed by slug on another decision's line, when the member texts SUBMIT, then the vote event names the browsed decision", async ({
    task,
    onTestFinished,
  }) => {
    const fixture = new SmsCommandFixture(task.id, onTestFinished);
    const { member } = await seed(fixture, {
      phone: NUMBERS.pickBrowsedSubmit,
      line: LINES.pickBrowsedSubmit,
      name: `Line Decision ${task.id}`,
    });
    const browsed = await fixture.createVotingInstance({
      owner: member,
      name: `Browsed Decision ${task.id}`,
      proposalTitles: PROPOSALS,
      votingRules: {
        voterBudget: 1_000_000,
        maxVotesPerMember: 10,
        ranked: true,
      },
    });
    await fixture.addMember(browsed.instanceProfileId, member);
    await run(
      smsInboundEvent({
        from: NUMBERS.pickBrowsedSubmit,
        to: LINES.pickBrowsedSubmit,
        keyword: 'proposals',
        argument: browsed.slug,
        messageSid: `SM-${task.id}-browse-other`,
      }),
    );
    await text(NUMBERS.pickBrowsedSubmit, LINES.pickBrowsedSubmit, '103');
    mockCapture.mockClear();

    const { result } = await keyword(
      NUMBERS.pickBrowsedSubmit,
      LINES.pickBrowsedSubmit,
      'submit',
    );

    expect(result).toEqual({ message: 'ballot submitted' });
    expect(mockCapture).toHaveBeenCalledWith(
      expect.objectContaining({
        event: 'sms_vote_recorded',
        properties: expect.objectContaining({
          decision: browsed.slug,
          decision_instance_id: browsed.instanceId,
        }),
      }),
    );
  });

  it('given two picks, when the owner deletes one of the proposals, then LIST shows the other alone and SUBMIT casts it', async ({
    task,
    onTestFinished,
  }) => {
    const fixture = new SmsCommandFixture(task.id, onTestFinished);
    const name = `Pick Deleted ${task.id}`;
    const { member, instanceId } = await seed(fixture, {
      phone: NUMBERS.pickDeleted,
      line: LINES.pickDeleted,
      name,
    });
    await text(NUMBERS.pickDeleted, LINES.pickDeleted, '102 101');
    await fixture.deleteProposal({ instanceId, owner: member, code: 102 });

    await keyword(NUMBERS.pickDeleted, LINES.pickDeleted, 'list');
    expect(recordedSms.at(-1)?.body).toBe(
      [
        `Your ${name} ballot:`,
        '1. 101 Crosswalk lighting $85,000.',
        '$85,000 allocated, $915,000 unspent.',
        'Text DONE to review, or a number to add.',
      ].join('\n'),
    );

    const { result } = await keyword(
      NUMBERS.pickDeleted,
      LINES.pickDeleted,
      'submit',
    );

    expect(result).toEqual({ message: 'ballot submitted' });
    const remaining = await db.query.proposals.findFirst({
      where: { processInstanceId: instanceId, shortCode: 101 },
      columns: { id: true },
    });
    const submission = await db.query.decisionsVoteSubmissions.findFirst({
      where: { processInstanceId: instanceId },
      columns: { voteData: true },
    });
    expect(submission?.voteData.selections?.map((s) => s.proposalId)).toEqual([
      remaining?.id,
    ]);
  });

  it('given a capped phase that charges a field the proposal template does not price, when the voter texts a code, then nothing is added and the reply says an admin must correct the decision', async ({
    task,
    onTestFinished,
  }) => {
    const fixture = new SmsCommandFixture(task.id, onTestFinished);
    const member = await fixture.createPhoneOnlyAccount(
      parsePhoneNumber(NUMBERS.pickMisconfigured),
    );
    const { instanceId, instanceProfileId } =
      await fixture.createVotingInstance({
        owner: member,
        name: `Pick Misconfigured ${task.id}`,
        proposalTitles: PROPOSALS,
        votingRules: { voterBudget: 1_000_000, voterCostField: 'cost' },
      });
    await fixture.addMember(instanceProfileId, member);
    await fixture.bindLine(
      instanceId,
      parsePhoneNumber(LINES.pickMisconfigured),
    );

    const { result } = await text(
      NUMBERS.pickMisconfigured,
      LINES.pickMisconfigured,
      '101',
    );

    expect(result).toEqual({ message: 'ballot unpriced' });
    expect(recordedSms.at(-1)?.body).toBe(
      'Voting is misconfigured: "cost" is not a priced field on the proposal template, so no ballot can be cast. Ask an admin to correct the decision.',
    );
    expect((await readDraftPicks(instanceId)) ?? []).toEqual([]);
  });

  it('given two picks and a capped phase whose cost field was pointed at an unpriced template field by a raw instance_data write (the admin update refuses it), when the voter texts REMOVE and MOVE, then each reply names the misconfiguration and the draft is unchanged', async ({
    task,
    onTestFinished,
  }) => {
    const fixture = new SmsCommandFixture(task.id, onTestFinished);
    const { instanceId } = await seed(fixture, {
      phone: NUMBERS.pickRepriced,
      line: LINES.pickRepriced,
      name: `Pick Repriced ${task.id}`,
    });
    await text(NUMBERS.pickRepriced, LINES.pickRepriced, '101 102');
    const before = await readDraftPicks(instanceId);
    await fixture.plantVotingRules({
      instanceId,
      voting: { voterCostField: 'cost' },
    });

    const { result: removed } = await keyword(
      NUMBERS.pickRepriced,
      LINES.pickRepriced,
      'remove',
      '101',
    );
    const { result: moved } = await keyword(
      NUMBERS.pickRepriced,
      LINES.pickRepriced,
      'move',
      '102 1',
    );

    expect(removed).toEqual({ message: 'ballot unpriced' });
    expect(moved).toEqual({ message: 'ballot unpriced' });
    expect(recordedSms.slice(-2).map((sms) => sms.body)).toEqual([
      'Voting is misconfigured: "cost" is not a priced field on the proposal template, so no ballot can be cast. Ask an admin to correct the decision.',
      'Voting is misconfigured: "cost" is not a priced field on the proposal template, so no ballot can be cast. Ask an admin to correct the decision.',
    ]);
    await expect(readDraftPicks(instanceId)).resolves.toEqual(before);
  });

  it('given a code no proposal has, then nothing is added and the member is told', async ({
    task,
    onTestFinished,
  }) => {
    const fixture = new SmsCommandFixture(task.id, onTestFinished);
    await seed(fixture, {
      phone: NUMBERS.pickUnknown,
      line: LINES.pickUnknown,
      name: `Pick Unknown ${task.id}`,
    });

    const { result } = await text(
      NUMBERS.pickUnknown,
      LINES.pickUnknown,
      '999',
    );

    expect(result).toEqual({ message: 'proposal not on ballot' });
    expect(recordedSms.map((sms) => sms.body)).toEqual([
      'No proposal with number 999 is on your ballot. Text PROPOSALS to browse the ballot.',
    ]);
  });

  it('given a member browsing on the shared number, when they text an unknown code and an empty SUBMIT, then both hints carry the decision slug', async ({
    task,
    onTestFinished,
  }) => {
    const fixture = new SmsCommandFixture(task.id, onTestFinished);
    const { slug } = await seed(fixture, {
      phone: NUMBERS.pickSlugHint,
      line: LINES.pickSlugHint,
      name: `Pick Slug Hint ${task.id}`,
    });
    await run(
      smsInboundEvent({
        from: NUMBERS.pickSlugHint,
        keyword: 'proposals',
        argument: slug,
        messageSid: `SM-${task.id}-proposals`,
      }),
    );

    const picked = await run(
      smsInboundEvent({
        from: NUMBERS.pickSlugHint,
        body: '999',
        messageSid: `SM-${task.id}-unknown-code`,
      }),
    );
    const submitted = await run(
      smsInboundEvent({
        from: NUMBERS.pickSlugHint,
        keyword: 'submit',
        messageSid: `SM-${task.id}-submit`,
      }),
    );

    expect(picked.result).toEqual({ message: 'proposal not on ballot' });
    expect(submitted.result).toEqual({ message: 'ballot empty' });
    expect(recordedSms.slice(-2).map((sms) => sms.body)).toEqual([
      `No proposal with number 999 is on your ballot. Text PROPOSALS ${slug} to browse the ballot.`,
      `Your ballot is empty. Text PROPOSALS ${slug} to browse, then a number to pick.`,
    ]);
  });

  it("given an empty SUBMIT on the decision's own line, then the hint names bare PROPOSALS", async ({
    task,
    onTestFinished,
  }) => {
    const fixture = new SmsCommandFixture(task.id, onTestFinished);
    await seed(fixture, {
      phone: NUMBERS.submitEmpty,
      line: LINES.submitEmpty,
      name: `Submit Empty ${task.id}`,
    });

    const { result } = await keyword(
      NUMBERS.submitEmpty,
      LINES.submitEmpty,
      'submit',
    );

    expect(result).toEqual({ message: 'ballot empty' });
    expect(recordedSms.at(-1)?.body).toBe(
      'Your ballot is empty. Text PROPOSALS to browse, then a number to pick.',
    );
  });

  it('given a decision that requires registration, when an unregistered member texts a code, then they are told to text VOTE first', async ({
    task,
    onTestFinished,
  }) => {
    const fixture = new SmsCommandFixture(task.id, onTestFinished);
    const name = `Pick Unenrolled ${task.id}`;
    await seed(fixture, {
      phone: NUMBERS.pickUnenrolled,
      line: LINES.pickUnenrolled,
      name,
      enrolment: { attestation: 'I affirm.', boundary: false },
    });

    const { result } = await text(
      NUMBERS.pickUnenrolled,
      LINES.pickUnenrolled,
      '101',
    );

    expect(result).toEqual({ message: 'register first' });
    expect(recordedSms.map((sms) => sms.body)).toEqual([
      `Text VOTE to register for ${name} before browsing its proposals.`,
    ]);
  });
  it("given a member with a draft on decision A's line, when they text a code and SUBMIT to decision B's line, then B's ballot is built and cast and A's draft is untouched", async ({
    task,
    onTestFinished,
  }) => {
    const fixture = new SmsCommandFixture(task.id, onTestFinished);
    const { member, instanceId: a } = await seed(fixture, {
      phone: NUMBERS.pickOtherLine,
      line: LINES.pickOtherLineA,
      name: `Pick A ${task.id}`,
    });
    const b = await fixture.createVotingInstance({
      owner: member,
      name: `Pick B ${task.id}`,
      proposalTitles: PROPOSALS,
      votingRules: {
        voterBudget: 1_000_000,
        maxVotesPerMember: 10,
        ranked: true,
      },
    });
    await fixture.addMember(b.instanceProfileId, member);
    await fixture.bindLine(
      b.instanceId,
      parsePhoneNumber(LINES.pickOtherLineB),
    );
    await text(NUMBERS.pickOtherLine, LINES.pickOtherLineA, '101');

    await text(NUMBERS.pickOtherLine, LINES.pickOtherLineB, '103');
    const { result } = await keyword(
      NUMBERS.pickOtherLine,
      LINES.pickOtherLineB,
      'submit',
    );

    expect(result).toEqual({ message: 'ballot submitted' });
    const submissions = await db.query.decisionsVoteSubmissions.findMany({
      where: { processInstanceId: { in: [a, b.instanceId] } },
      columns: { processInstanceId: true },
    });
    expect(submissions.map((row) => row.processInstanceId)).toEqual([
      b.instanceId,
    ]);
    await expect(readDraftPicks(a)).resolves.toEqual([expect.any(String)]);
  });

  it('given voting closed after a member built a draft, when they text LIST, DONE, REMOVE and MOVE, then each says voting is not open and the draft is unchanged', async ({
    task,
    onTestFinished,
  }) => {
    const fixture = new SmsCommandFixture(task.id, onTestFinished);
    const name = `Pick Closed ${task.id}`;
    const { instanceId } = await seed(fixture, {
      phone: NUMBERS.pickClosed,
      line: LINES.pickClosed,
      name,
    });
    await text(NUMBERS.pickClosed, LINES.pickClosed, '101 102');
    await fixture.closeVoting(instanceId);

    const results = [
      await keyword(NUMBERS.pickClosed, LINES.pickClosed, 'list'),
      await keyword(NUMBERS.pickClosed, LINES.pickClosed, 'done'),
      await keyword(NUMBERS.pickClosed, LINES.pickClosed, 'remove', '101'),
      await keyword(NUMBERS.pickClosed, LINES.pickClosed, 'move', '102 1'),
    ];

    expect(results.map((r) => r.result)).toEqual(
      Array.from({ length: 4 }, () => ({ message: 'voting closed' })),
    );
    expect(recordedSms.slice(-4).map((sms) => sms.body)).toEqual(
      Array.from(
        { length: 4 },
        () =>
          `Voting is not open for ${name}. Text SHOW to see your decisions.`,
      ),
    );
    await expect(readDraftPicks(instanceId)).resolves.toHaveLength(2);
  });

  it('given a SUBMIT run that stopped after the vote was written, when the text runs again, then the draft is cleared, the event carries the ballot as its id, and the reply says the ballot is already in', async ({
    task,
    onTestFinished,
  }) => {
    const fixture = new SmsCommandFixture(task.id, onTestFinished);
    const { member, instanceId } = await seed(fixture, {
      phone: NUMBERS.pickRetry,
      line: LINES.pickRetry,
      name: `Pick Retry ${task.id}`,
    });
    await text(NUMBERS.pickRetry, LINES.pickRetry, '102 101');
    const picks = await readDraftPicks(instanceId);
    const written = await submitVote({
      data: {
        processInstanceId: instanceId,
        selectedProposalIds: picks!,
        authUserId: member.authUserId,
      },
      authUserId: member.authUserId,
    });

    const { result } = await keyword(
      NUMBERS.pickRetry,
      LINES.pickRetry,
      'submit',
    );

    expect(result).toEqual({ message: 'ballot already submitted' });
    expect(inngest.send).toHaveBeenCalledWith(
      expect.objectContaining({
        id: `vote-submitted-${written.id}`,
        name: Events.voteSubmitted.name,
        data: { voteSubmissionId: written.id, processInstanceId: instanceId },
      }),
    );
    await expect(readDraftPicks(instanceId)).resolves.toBeNull();
    expect(recordedSms.at(-1)?.body).toBe(
      "Your ballot is already in. One ballot per person. Text SHOW for this decision's status.",
    );
  });
  it("given a registration waiting for an address in decision A, when the voter texts a code to decision B's line, then it becomes a pick on B and A still waits for the address", async ({
    task,
    onTestFinished,
  }) => {
    const fixture = new SmsCommandFixture(task.id, onTestFinished);
    const { member, instanceId: a } = await seed(fixture, {
      phone: NUMBERS.pickWhilePending,
      line: LINES.pickPendingA,
      name: `Pending A ${task.id}`,
      enrolment: { attestation: 'I live here.', boundary: false },
    });
    const b = await fixture.createVotingInstance({
      owner: member,
      name: `Pending B ${task.id}`,
      proposalTitles: PROPOSALS,
      votingRules: {
        voterBudget: 1_000_000,
        maxVotesPerMember: 10,
        ranked: true,
      },
    });
    await fixture.addMember(b.instanceProfileId, member);
    await fixture.bindLine(b.instanceId, parsePhoneNumber(LINES.pickPendingB));
    await run(
      smsInboundEvent({
        from: NUMBERS.pickWhilePending,
        to: LINES.pickPendingA,
        keyword: 'vote',
      }),
    );

    const { result } = await text(
      NUMBERS.pickWhilePending,
      LINES.pickPendingB,
      '103',
    );

    expect(result).toEqual({ message: 'picks added' });
    await expect(readDraftPicks(b.instanceId)).resolves.toEqual([
      expect.any(String),
    ]);
    await expect(
      findVoterEnrolment({
        processInstanceId: a,
        authUserId: member.authUserId,
      }),
    ).resolves.toMatchObject({ enrolledAt: null });
  });

  it("given a confirmed number that is not a member texts a code to a private decision's line, then they are told the decision is not available and nothing is written", async ({
    task,
    onTestFinished,
  }) => {
    const fixture = new SmsCommandFixture(task.id, onTestFinished);
    const owner = await fixture.createPhoneOnlyAccount(
      parsePhoneNumber('+15005550021'),
    );
    const stranger = await fixture.createPhoneOnlyAccount(
      parsePhoneNumber(NUMBERS.pickStranger),
    );
    const { instanceId } = await fixture.createVotingInstance({
      owner,
      name: `Private Picks ${task.id}`,
      proposalTitles: PROPOSALS,
      votingRules: {
        voterBudget: 1_000_000,
        maxVotesPerMember: 10,
        ranked: true,
      },
    });
    await fixture.bindLine(instanceId, parsePhoneNumber(LINES.pickStranger));
    expect(stranger.authUserId).not.toBe(owner.authUserId);

    const { result } = await text(
      NUMBERS.pickStranger,
      LINES.pickStranger,
      '101',
    );

    expect(result).toEqual({ message: 'decision not found' });
    expect(recordedSms.map((sms) => sms.body)).toEqual([
      'That decision is not available to you. Text SHOW to list your decisions.',
    ]);
    await expect(readDraftPicks(instanceId)).resolves.toBeNull();
  });
  it('given a voting phase with no budget cap and a proposal whose cost is not an amount, when the voter texts its code, then it becomes a pick with no cost shown', async ({
    task,
    onTestFinished,
  }) => {
    const fixture = new SmsCommandFixture(task.id, onTestFinished);
    const member = await fixture.createPhoneOnlyAccount(
      parsePhoneNumber(NUMBERS.pickUncapped),
    );
    const { instanceId, instanceProfileId } =
      await fixture.createVotingInstance({
        owner: member,
        name: `Pick Uncapped ${task.id}`,
        proposalTitles: [
          { title: 'Crosswalk lighting', budget: 85_000 },
          { title: 'Odd cost', budget: 'about a quarter million' },
        ],
        votingRules: { maxVotesPerMember: 10, ranked: true },
      });
    await fixture.addMember(instanceProfileId, member);
    await fixture.bindLine(instanceId, parsePhoneNumber(LINES.pickUncapped));

    const { result } = await text(
      NUMBERS.pickUncapped,
      LINES.pickUncapped,
      '102',
    );

    expect(result).toEqual({ message: 'picks added' });
    expect(recordedSms.at(-1)?.body).toContain('Pick 1: "Odd cost"');
    await expect(readDraftPicks(instanceId)).resolves.toEqual([
      expect.any(String),
    ]);
  });

  it('given a voter who built a draft through a public decision, when its public access is removed and they text SUBMIT, then they are told the decision is not available and no vote is written', async ({
    task,
    onTestFinished,
  }) => {
    const fixture = new SmsCommandFixture(task.id, onTestFinished);
    const owner = await fixture.createPhoneOnlyAccount(
      parsePhoneNumber('+15005550024'),
    );
    const voter = await fixture.createPhoneOnlyAccount(
      parsePhoneNumber(NUMBERS.pickRevoked),
    );
    const { instanceId, instanceProfileId } =
      await fixture.createVotingInstance({
        owner,
        name: `Pick Revoked ${task.id}`,
        proposalTitles: PROPOSALS,
        votingRules: {
          voterBudget: 1_000_000,
          maxVotesPerMember: 10,
          ranked: true,
        },
      });
    await fixture.makePublic(instanceProfileId);
    await fixture.bindLine(instanceId, parsePhoneNumber(LINES.pickRevoked));
    await text(NUMBERS.pickRevoked, LINES.pickRevoked, '101');
    await removeDecisionPublicAccess({ instanceId });
    expect(voter.authUserId).not.toBe(owner.authUserId);

    const { result } = await keyword(
      NUMBERS.pickRevoked,
      LINES.pickRevoked,
      'submit',
    );

    expect(result).toEqual({ message: 'decision not found' });
    expect(recordedSms.at(-1)?.body).toBe(
      'That decision is not available to you. Text SHOW to list your decisions.',
    );
    await expect(
      db.query.decisionsVoteSubmissions.findFirst({
        where: { processInstanceId: instanceId },
      }),
    ).resolves.toBeUndefined();
  });
  it('given a capped ballot and a proposal whose cost is not an amount, when the voter texts its code, then the reply names that proposal instead of saying voting is closed', async ({
    task,
    onTestFinished,
  }) => {
    const fixture = new SmsCommandFixture(task.id, onTestFinished);
    const member = await fixture.createPhoneOnlyAccount(
      parsePhoneNumber(NUMBERS.pickUnpriced),
    );
    const { instanceId, instanceProfileId } =
      await fixture.createVotingInstance({
        owner: member,
        name: `Pick Unpriced ${task.id}`,
        proposalTitles: [
          { title: 'Crosswalk lighting', budget: 85_000 },
          { title: 'Odd cost', budget: 'about a quarter million' },
        ],
        votingRules: {
          voterBudget: 1_000_000,
          maxVotesPerMember: 10,
          ranked: true,
        },
      });
    await fixture.addMember(instanceProfileId, member);
    await fixture.bindLine(instanceId, parsePhoneNumber(LINES.pickUnpriced));

    const { result } = await text(
      NUMBERS.pickUnpriced,
      LINES.pickUnpriced,
      '102',
    );

    expect(result).toEqual({ message: 'ballot unpriced' });
    expect(recordedSms.at(-1)?.body).toBe(
      'The budget of "Odd cost" is not a valid amount, so this ballot cannot be priced. Remove it from your ballot, or ask an admin to correct the proposal.',
    );
  });

  it('given a member who registered before the attestation was rewritten, when they text a code, then the pick lands because enrolment records only the time', async ({
    task,
    onTestFinished,
  }) => {
    const fixture = new SmsCommandFixture(task.id, onTestFinished);
    const name = `Pick Slug Rewritten ${task.id}`;
    const member = await fixture.createPhoneOnlyAccount(
      parsePhoneNumber(NUMBERS.pickSlugRewritten),
    );
    const { instanceId, slug } = await fixture.createVotingInstance({
      owner: member,
      name,
      proposalTitles: PROPOSALS,
      votingRules: {
        voterBudget: 1_000_000,
        maxVotesPerMember: 10,
        ranked: true,
        enrolment: { attestation: 'I live here.', boundary: false },
      },
      ownerIsAdmin: true,
    });
    const key = {
      processInstanceId: instanceId,
      authUserId: member.authUserId,
    };
    await resolveVoterAddress({
      ...key,
      address: 'anywhere',
      geocode: async () => [{ lat: 40.5, lng: -73.5 }],
    });
    await affirmVoterAttestation(key);
    await run(
      smsInboundEvent({
        from: NUMBERS.pickSlugRewritten,
        keyword: 'proposals',
        argument: slug,
      }),
    );
    await fixture.rewriteAttestation({
      instanceId,
      owner: member,
      attestation: `I still live here ${task.id}.`,
    });

    const { result } = await run(
      smsInboundEvent({
        from: NUMBERS.pickSlugRewritten,
        body: '101',
        messageSid: `SM-${task.id}-code`,
      }),
    );

    expect(result).toEqual({ message: 'picks added' });
    expect(recordedSms.at(-1)?.body).toContain('Pick 1:');
    await expect(readDraftPicks(instanceId)).resolves.toHaveLength(1);
  });

  it('given a member whose ballot is in, when they text LIST, then the reply says the ballot is already in and no draft row returns', async ({
    task,
    onTestFinished,
  }) => {
    const fixture = new SmsCommandFixture(task.id, onTestFinished);
    const { instanceId } = await seed(fixture, {
      phone: NUMBERS.pickAfterList,
      line: LINES.pickAfterList,
      name: `Pick After List ${task.id}`,
    });
    await text(NUMBERS.pickAfterList, LINES.pickAfterList, '101');
    await keyword(NUMBERS.pickAfterList, LINES.pickAfterList, 'submit');

    const { result } = await keyword(
      NUMBERS.pickAfterList,
      LINES.pickAfterList,
      'list',
    );

    expect(result).toEqual({ message: 'ballot already submitted' });
    expect(recordedSms.at(-1)?.body).toBe(
      "Your ballot is already in. One ballot per person. Text SHOW for this decision's status.",
    );
    await expect(readDraftPicks(instanceId)).resolves.toBeNull();
  });

  it('given a member whose ballot is in, when they text a code, REMOVE and MOVE, then each says the ballot is already in and nothing is written', async ({
    task,
    onTestFinished,
  }) => {
    const fixture = new SmsCommandFixture(task.id, onTestFinished);
    const { instanceId } = await seed(fixture, {
      phone: NUMBERS.pickAfterEdit,
      line: LINES.pickAfterEdit,
      name: `Pick After Edit ${task.id}`,
    });
    await text(NUMBERS.pickAfterEdit, LINES.pickAfterEdit, '101');
    await keyword(NUMBERS.pickAfterEdit, LINES.pickAfterEdit, 'submit');

    const picked = await text(
      NUMBERS.pickAfterEdit,
      LINES.pickAfterEdit,
      '102',
    );
    const removed = await keyword(
      NUMBERS.pickAfterEdit,
      LINES.pickAfterEdit,
      'remove',
      '101',
    );
    const moved = await keyword(
      NUMBERS.pickAfterEdit,
      LINES.pickAfterEdit,
      'move',
      '101 1',
    );

    expect(picked.result).toEqual({ message: 'ballot already submitted' });
    expect(removed.result).toEqual({ message: 'ballot already submitted' });
    expect(moved.result).toEqual({ message: 'ballot already submitted' });
    expect(recordedSms.slice(-3).map((sms) => sms.body)).toEqual(
      Array.from(
        { length: 3 },
        () =>
          "Your ballot is already in. One ballot per person. Text SHOW for this decision's status.",
      ),
    );
    await expect(readDraftPicks(instanceId)).resolves.toBeNull();
  });
});

describe('handleSMSCommand browsing: access and decision choice', () => {
  const PROPOSALS = [
    { title: 'Crosswalk lighting', budget: 85_000 },
    { title: 'Bike lane', budget: 310_000 },
  ];

  const run = (event: ReturnType<typeof smsInboundEvent>) =>
    new InngestTestEngine({ function: handleSMSCommand }).execute({
      events: [event],
    });

  it("given a confirmed number that is not a member texts INFO to a private decision's line, then nothing about the proposal is sent", async ({
    task,
    onTestFinished,
  }) => {
    const fixture = new SmsCommandFixture(task.id, onTestFinished);
    const owner = await fixture.createPhoneOnlyAccount(
      parsePhoneNumber('+15005550020'),
    );
    const stranger = await fixture.createPhoneOnlyAccount(
      parsePhoneNumber(NUMBERS.infoStranger),
    );
    const { instanceId } = await fixture.createVotingInstance({
      owner,
      name: `Private Line ${task.id}`,
      proposalTitles: PROPOSALS,
    });
    await fixture.bindLine(instanceId, parsePhoneNumber(LINES.infoStranger));
    expect(stranger.authUserId).not.toBe(owner.authUserId);

    const { result } = await run(
      smsInboundEvent({
        from: NUMBERS.infoStranger,
        to: LINES.infoStranger,
        keyword: 'info',
        argument: '101',
      }),
    );

    expect(result).toEqual({ message: 'decision not found' });
    expect(recordedSms.map((sms) => sms.body)).toEqual([
      'That decision is not available to you. Text SHOW to list your decisions.',
    ]);
  });

  it("given a member browses another decision by slug on a line, when they text MORE, then the next page is that decision's, not the line's", async ({
    task,
    onTestFinished,
  }) => {
    const fixture = new SmsCommandFixture(task.id, onTestFinished);
    const member = await fixture.createPhoneOnlyAccount(
      parsePhoneNumber(NUMBERS.browseOtherSlug),
    );
    const lineDecision = await fixture.createVotingInstance({
      owner: member,
      name: `Line Decision ${task.id}`,
      proposalTitles: PROPOSALS,
    });
    const other = await fixture.createVotingInstance({
      owner: member,
      name: `Other Decision ${task.id}`,
      proposalTitles: [
        { title: 'Speed humps', budget: 45_000 },
        { title: 'Bus shelters', budget: 60_000 },
        { title: 'Alley lighting', budget: 120_000 },
        { title: 'Tree planting', budget: 150_000 },
        { title: 'Pool hours', budget: 90_000 },
        { title: 'Library wifi', budget: 30_000 },
      ],
    });
    await fixture.addMember(lineDecision.instanceProfileId, member);
    await fixture.addMember(other.instanceProfileId, member);
    await fixture.bindLine(
      lineDecision.instanceId,
      parsePhoneNumber(LINES.browseOtherSlug),
    );
    await run(
      smsInboundEvent({
        from: NUMBERS.browseOtherSlug,
        to: LINES.browseOtherSlug,
        keyword: 'proposals',
        argument: other.slug,
      }),
    );

    const { result } = await run(
      smsInboundEvent({
        from: NUMBERS.browseOtherSlug,
        to: LINES.browseOtherSlug,
        keyword: 'more',
      }),
    );

    expect(result).toEqual({ message: 'next ballot page sent' });
    expect(recordedSms.at(-1)?.body).toBe(
      "Next 1:\n106 Library wifi ($30,000)\nText a proposal's number to add it to your ballot, or INFO and a number for details.",
    );
  });

  it("given a member who browsed decision A on its own line, when they text INFO 101 and then MORE to decision B's line, then both answer about B", async ({
    task,
    onTestFinished,
  }) => {
    const fixture = new SmsCommandFixture(task.id, onTestFinished);
    const member = await fixture.createPhoneOnlyAccount(
      parsePhoneNumber(NUMBERS.browseOtherLine),
    );
    const a = await fixture.createVotingInstance({
      owner: member,
      name: `Decision A ${task.id}`,
      proposalTitles: PROPOSALS,
    });
    const b = await fixture.createVotingInstance({
      owner: member,
      name: `Decision B ${task.id}`,
      proposalTitles: [
        { title: 'Speed humps', budget: 45_000 },
        { title: 'Bus shelters', budget: 60_000 },
        { title: 'Alley lighting', budget: 120_000 },
        { title: 'Tree planting', budget: 150_000 },
        { title: 'Pool hours', budget: 90_000 },
        { title: 'Library wifi', budget: 30_000 },
      ],
    });
    await fixture.addMember(a.instanceProfileId, member);
    await fixture.addMember(b.instanceProfileId, member);
    await fixture.bindLine(
      a.instanceId,
      parsePhoneNumber(LINES.browseOtherLineA),
    );
    await fixture.bindLine(
      b.instanceId,
      parsePhoneNumber(LINES.browseOtherLineB),
    );
    await run(
      smsInboundEvent({
        from: NUMBERS.browseOtherLine,
        to: LINES.browseOtherLineA,
        keyword: 'proposals',
      }),
    );

    const info = await run(
      smsInboundEvent({
        from: NUMBERS.browseOtherLine,
        to: LINES.browseOtherLineB,
        keyword: 'info',
        argument: '101',
        messageSid: `SM-${task.id}-info`,
      }),
    );
    await run(
      smsInboundEvent({
        from: NUMBERS.browseOtherLine,
        to: LINES.browseOtherLineB,
        keyword: 'proposals',
        messageSid: `SM-${task.id}-proposals-b`,
      }),
    );
    const more = await run(
      smsInboundEvent({
        from: NUMBERS.browseOtherLine,
        to: LINES.browseOtherLineB,
        keyword: 'more',
        messageSid: `SM-${task.id}-more`,
      }),
    );

    expect(info.result).toEqual({ message: 'proposal info sent' });
    expect(more.result).toEqual({ message: 'next ballot page sent' });
    expect(recordedSms.map((sms) => sms.body).slice(1)).toEqual([
      '101 "Speed humps" ($45,000)\nNo summary.\nText 101 to add it to your ballot.',
      expect.stringContaining('101 Speed humps ($45,000)'),
      "Next 1:\n106 Library wifi ($30,000)\nText a proposal's number to add it to your ballot, or INFO and a number for details.",
    ]);
  });

  it('given a decision a member browsed is cancelled, when they text MORE and INFO to its line, then both say it is not available', async ({
    task,
    onTestFinished,
  }) => {
    const fixture = new SmsCommandFixture(task.id, onTestFinished);
    const member = await fixture.createPhoneOnlyAccount(
      parsePhoneNumber(NUMBERS.browseUnpublished),
    );
    const { instanceId } = await fixture.createVotingInstance({
      owner: member,
      name: `Cancelled ${task.id}`,
      proposalTitles: [
        { title: 'Speed humps', budget: 45_000 },
        { title: 'Bus shelters', budget: 60_000 },
        { title: 'Alley lighting', budget: 120_000 },
        { title: 'Tree planting', budget: 150_000 },
        { title: 'Pool hours', budget: 90_000 },
        { title: 'Library wifi', budget: 30_000 },
      ],
      ownerIsAdmin: true,
    });
    await fixture.bindLine(
      instanceId,
      parsePhoneNumber(LINES.browseUnpublished),
    );
    await run(
      smsInboundEvent({
        from: NUMBERS.browseUnpublished,
        to: LINES.browseUnpublished,
        keyword: 'proposals',
      }),
    );
    await fixture.setStatus({
      instanceId,
      owner: member,
      status: ProcessStatus.CANCELLED,
    });

    const more = await run(
      smsInboundEvent({
        from: NUMBERS.browseUnpublished,
        to: LINES.browseUnpublished,
        keyword: 'more',
        messageSid: `SM-${task.id}-more`,
      }),
    );
    const info = await run(
      smsInboundEvent({
        from: NUMBERS.browseUnpublished,
        to: LINES.browseUnpublished,
        keyword: 'info',
        argument: '101',
        messageSid: `SM-${task.id}-info`,
      }),
    );

    expect(more.result).toEqual({ message: 'decision not found' });
    expect(info.result).toEqual({ message: 'decision not found' });
    expect(recordedSms.map((sms) => sms.body).slice(1)).toEqual([
      'That decision is not available to you. Text SHOW to list your decisions.',
      'That decision is not available to you. Text SHOW to list your decisions.',
    ]);
  });
});

describe('handleSMSCommand with a pick limit', () => {
  it('given a phase that allows one pick, when the member texts a second code, then it is not added and the reply says how to make room', async ({
    task,
    onTestFinished,
  }) => {
    const fixture = new SmsCommandFixture(task.id, onTestFinished);
    const member = await fixture.createPhoneOnlyAccount(
      parsePhoneNumber(NUMBERS.pickLimit),
    );
    const { instanceId, instanceProfileId } =
      await fixture.createVotingInstance({
        owner: member,
        name: `Pick Limit ${task.id}`,
        proposalTitles: [
          { title: 'Crosswalk lighting', budget: 85_000 },
          { title: 'Bike lane', budget: 310_000 },
        ],
        votingRules: { voterBudget: 1_000_000, maxVotesPerMember: 1 },
      });
    await fixture.addMember(instanceProfileId, member);
    await fixture.bindLine(instanceId, parsePhoneNumber(LINES.pickLimit));
    const run = (body: string) =>
      new InngestTestEngine({ function: handleSMSCommand }).execute({
        events: [
          smsInboundEvent({
            from: NUMBERS.pickLimit,
            to: LINES.pickLimit,
            body,
            messageSid: `SM-${task.id}-${body}`,
          }),
        ],
      });
    await run('101');

    const { result } = await run('102');

    expect(result).toEqual({ message: 'pick limit reached' });
    expect(recordedSms.at(-1)?.body).toBe(
      '"Bike lane" was not added: your ballot already holds the most picks allowed (1). REMOVE one to add another.',
    );
  });
});

describe('handleSMSCommand analytics', () => {
  const run = (event: ReturnType<typeof smsInboundEvent>) =>
    new InngestTestEngine({ function: handleSMSCommand }).execute({
      events: [event],
    });

  beforeEach(() => {
    mockCapture.mockClear();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('given a member texts SHOW with a slug, then the parse and the reply are captured without the phone number', async ({
    task,
    onTestFinished,
  }) => {
    vi.stubEnv('SMS_ANALYTICS_HMAC_SECRET', 'test-sms-analytics-secret');
    const fixture = new SmsCommandFixture(task.id, onTestFinished);
    const phone = parsePhoneNumber('+15005550301');
    const member = await fixture.createPhoneOnlyAccount(phone);
    const { instanceProfileId, slug } = await fixture.createVotingInstance({
      owner: member,
      name: `Analytics Show ${task.id}`,
      proposalTitles: [{ title: 'Crosswalk lighting', budget: 85_000 }],
    });
    await fixture.addMember(instanceProfileId, member);

    const { result } = await run(
      smsInboundEvent({ from: phone, keyword: 'show', argument: slug }),
    );

    expect(result).toEqual({ message: 'decision sent' });
    expect(mockCapture).toHaveBeenCalledWith({
      distinctId: member.authUserId,
      event: 'sms_command_parsed',
      properties: { keyword: 'show', has_argument: true, decision: null },
      // The capture runs inside the resolve-context step; the dedupe uuid
      // keeps the count at one per inbound text when the step retries.
      uuid: expect.any(String),
    });
    // The reply goes to a known account, so it joins the member's person
    // rather than the phone pseudonym.
    expect(mockCapture).toHaveBeenCalledWith({
      distinctId: member.authUserId,
      event: 'sms_reply_sent',
      properties: {
        purpose: 'answer an SMS command',
        status: 'accepted',
        retryable: null,
        reason: null,
        provider_message_id: recordedSms[0]?.providerMessageId,
      },
    });
    expect(JSON.stringify(mockCapture.mock.calls)).not.toContain('5005550301');
  });

  it('given no HMAC secret, when a member texts, then the parse and the reply are both captured under the account', async ({
    task,
    onTestFinished,
  }) => {
    const fixture = new SmsCommandFixture(task.id, onTestFinished);
    const phone = parsePhoneNumber('+15005550302');
    const member = await fixture.createPhoneOnlyAccount(phone);

    const { result } = await run(
      smsInboundEvent({ from: phone, keyword: 'info-help' }),
    );

    expect(result).toEqual({ message: 'command list sent' });
    expect(mockCapture).toHaveBeenCalledWith(
      expect.objectContaining({
        distinctId: member.authUserId,
        event: 'sms_command_parsed',
      }),
    );
    // The account id needs no pseudonym, so the reply event survives the
    // missing secret.
    expect(mockCapture).toHaveBeenCalledWith(
      expect.objectContaining({
        distinctId: member.authUserId,
        event: 'sms_reply_sent',
      }),
    );
    expect(JSON.stringify(mockCapture.mock.calls)).not.toContain('5005550302');
  });

  it('given free text, then the parse is captured as free_text', async ({
    task,
    onTestFinished,
  }) => {
    const fixture = new SmsCommandFixture(task.id, onTestFinished);
    const phone = parsePhoneNumber('+15005550303');
    const member = await fixture.createPhoneOnlyAccount(phone);

    await run(smsInboundEvent({ from: phone, body: 'hello there' }));

    expect(mockCapture).toHaveBeenCalledWith({
      distinctId: member.authUserId,
      event: 'sms_command_parsed',
      properties: { keyword: 'free_text', has_argument: false, decision: null },
      uuid: expect.any(String),
    });
    expect(JSON.stringify(mockCapture.mock.calls)).not.toContain('hello there');
  });
});

describe('handleSMSCommand translating member content', () => {
  const run = (event: ReturnType<typeof smsInboundEvent>) =>
    new InngestTestEngine({ function: handleSMSCommand }).execute({
      events: [event],
    });

  const proposalIdsByTitle = async (
    instanceId: string,
  ): Promise<Map<string, string>> => {
    const rows = await db
      .select({ id: proposals.id, proposalData: proposals.proposalData })
      .from(proposals)
      .where(eq(proposals.processInstanceId, instanceId));
    return new Map(
      rows.map((row) => [
        (row.proposalData as { title?: string }).title ?? '',
        row.id,
      ]),
    );
  };

  const cleanupTranslations = (
    onTestFinished: (fn: () => Promise<void>) => void,
    keys: string[],
  ) => {
    onTestFinished(async () => {
      await db
        .delete(contentTranslations)
        .where(inArray(contentTranslations.contentKey, keys));
    });
  };

  const seedSpanishMember = async (
    fixture: SmsCommandFixture,
    {
      phone,
      line,
      name,
      proposalTitles,
      enrolment,
    }: {
      phone: string;
      line: string;
      name: string;
      proposalTitles: Array<{ title: string; budget: number }>;
      enrolment?: { attestation: string; boundary: boolean };
    },
  ) => {
    const member = await fixture.createPhoneOnlyAccount(
      parsePhoneNumber(phone),
    );
    await setUserLocale({ authUserId: member.authUserId, locale: 'es' });
    const { instanceId, instanceProfileId } =
      await fixture.createVotingInstance({
        owner: member,
        name,
        proposalTitles,
        ...(enrolment ? { enrolment } : {}),
      });
    await fixture.addMember(instanceProfileId, member);
    await fixture.bindLine(instanceId, parsePhoneNumber(line));
    return { member, instanceId };
  };

  beforeEach(() => {
    mockTranslateText.mockClear();
  });

  it('given a Spanish member texts PROPOSALS, then the proposal titles arrive translated and land in the cache', async ({
    task,
    onTestFinished,
  }) => {
    const fixture = new SmsCommandFixture(task.id, onTestFinished);
    const name = `Contenido Browse ${task.id}`;
    const { instanceId } = await seedSpanishMember(fixture, {
      phone: NUMBERS.contentBrowse,
      line: LINES.contentBrowse,
      name,
      proposalTitles: [
        { title: 'Crosswalk lighting', budget: 85_000 },
        { title: 'Bike lane', budget: 310_000 },
      ],
    });
    const ids = await proposalIdsByTitle(instanceId);
    const keys = [
      `proposal:${ids.get('Crosswalk lighting')}:title`,
      `proposal:${ids.get('Bike lane')}:title`,
    ];
    cleanupTranslations(onTestFinished, keys);

    const { result } = await run(
      smsInboundEvent({
        from: NUMBERS.contentBrowse,
        to: LINES.contentBrowse,
        keyword: 'proposals',
      }),
    );

    expect(result).toEqual({ message: 'ballot page sent' });
    expect(recordedSms.map((sms) => sms.body)).toEqual([
      `${name} tiene 2 propuestas. Primeras 2:\n101 [ES] Crosswalk lighting ($85,000)\n102 [ES] Bike lane ($310,000)\nEnvia el numero de una propuesta para agregarla a tu boleta, o INFO y un numero para detalles.`,
    ]);
    const rows = await db
      .select()
      .from(contentTranslations)
      .where(inArray(contentTranslations.contentKey, keys));
    expect(rows).toHaveLength(2);
  });

  it('given a Spanish member texts INFO with a cached translation, then the title and summary arrive from the cache without a provider call', async ({
    task,
    onTestFinished,
  }) => {
    const fixture = new SmsCommandFixture(task.id, onTestFinished);
    const name = `Contenido Info ${task.id}`;
    const { instanceId } = await seedSpanishMember(fixture, {
      phone: NUMBERS.contentInfo,
      line: LINES.contentInfo,
      name,
      proposalTitles: [{ title: 'Crosswalk lighting', budget: 85_000 }],
    });
    const ids = await proposalIdsByTitle(instanceId);
    const proposalId = ids.get('Crosswalk lighting');
    const description = 'A lit crosswalk for the school.';
    const [row] = await db
      .select({ proposalData: proposals.proposalData })
      .from(proposals)
      .where(eq(proposals.id, proposalId!));
    const { collaborationDocId } = row!.proposalData as {
      collaborationDocId: string;
    };
    mockCollab.setDocFragments(collaborationDocId, {
      title: 'Crosswalk lighting',
      budget: JSON.stringify({ amount: 85_000, currency: 'USD' }),
      summary: description,
    });
    const manager = new TestTranslationDataManager(onTestFinished);
    await manager.seedTranslation({
      contentKey: `proposal:${proposalId}:title`,
      sourceText: 'Crosswalk lighting',
      translatedText: '[ES-CACHED] Cruce peatonal',
      sourceLocale: 'en',
      targetLocale: 'ES',
    });
    await manager.seedTranslation({
      contentKey: `proposal:${proposalId}:summary`,
      sourceText: description,
      translatedText: '[ES-CACHED] Un cruce iluminado para la escuela.',
      sourceLocale: 'en',
      targetLocale: 'ES',
    });
    mockTranslateText.mockClear();

    const { result } = await run(
      smsInboundEvent({
        from: NUMBERS.contentInfo,
        to: LINES.contentInfo,
        keyword: 'info',
        argument: '101',
      }),
    );

    expect(result).toEqual({ message: 'proposal info sent' });
    expect(recordedSms.map((sms) => sms.body)).toEqual([
      `101 "[ES-CACHED] Cruce peatonal" ($85,000)\n[ES-CACHED] Un cruce iluminado para la escuela.\nEnvia 101 para agregarla a tu boleta.`,
    ]);
    expect(mockTranslateText).not.toHaveBeenCalled();
  });

  it('given a Spanish member texts VOTE to a decision with an attestation, then the attestation arrives translated', async ({
    task,
    onTestFinished,
  }) => {
    const fixture = new SmsCommandFixture(task.id, onTestFinished);
    const name = `Contenido Vote ${task.id}`;
    const attestation = 'I affirm that I live here.';
    const { instanceId } = await seedSpanishMember(fixture, {
      phone: NUMBERS.contentVote,
      line: LINES.contentVote,
      name,
      proposalTitles: [{ title: 'Crosswalk lighting', budget: 85_000 }],
      enrolment: { attestation, boundary: false },
    });
    cleanupTranslations(onTestFinished, [
      `enrolment:${instanceId}:attestation`,
    ]);

    const { result } = await run(
      smsInboundEvent({
        from: NUMBERS.contentVote,
        to: LINES.contentVote,
        keyword: 'vote',
      }),
    );

    expect(result).toEqual({ message: 'attestation sent' });
    expect(recordedSms.map((sms) => sms.body)).toEqual([
      `Direccion encontrada.\nResponde AGREE para registrarte en ${name}:\n"[ES] ${attestation}"`,
    ]);
  });

  it('given a Spanish member texts a proposal number, then the added pick arrives with its translated title', async ({
    task,
    onTestFinished,
  }) => {
    const fixture = new SmsCommandFixture(task.id, onTestFinished);
    const name = `Contenido Pick ${task.id}`;
    const { instanceId } = await seedSpanishMember(fixture, {
      phone: NUMBERS.contentPick,
      line: LINES.contentPick,
      name,
      proposalTitles: [{ title: 'Crosswalk lighting', budget: 85_000 }],
    });
    const ids = await proposalIdsByTitle(instanceId);
    cleanupTranslations(onTestFinished, [
      `proposal:${ids.get('Crosswalk lighting')}:title`,
    ]);

    const { result } = await run(
      smsInboundEvent({
        from: NUMBERS.contentPick,
        to: LINES.contentPick,
        body: '101',
      }),
    );

    expect(result).toEqual({ message: 'picks added' });
    expect(recordedSms.map((sms) => sms.body)).toEqual([
      `Seleccion 1: "[ES] Crosswalk lighting" ($85,000).\nPara agregar otra seleccion, envia su numero. Envia PROPOSALS para explorar, LIST para ver tu boleta, o DONE para revisar.`,
    ]);
  });

  it('given the translation provider is down, then the Spanish member still gets the page with the source titles', async ({
    task,
    onTestFinished,
  }) => {
    const fixture = new SmsCommandFixture(task.id, onTestFinished);
    const name = `Contenido Down ${task.id}`;
    await seedSpanishMember(fixture, {
      phone: NUMBERS.contentFailOpen,
      line: LINES.contentFailOpen,
      name,
      proposalTitles: [
        { title: 'Crosswalk lighting', budget: 85_000 },
        { title: 'Bike lane', budget: 310_000 },
      ],
    });
    mockTranslateText.mockImplementationOnce(() => {
      throw new Error('deepl down');
    });

    const { result } = await run(
      smsInboundEvent({
        from: NUMBERS.contentFailOpen,
        to: LINES.contentFailOpen,
        keyword: 'proposals',
      }),
    );

    expect(result).toEqual({ message: 'ballot page sent' });
    expect(recordedSms).toHaveLength(1);
    expect(recordedSms[0]!.body).toContain('101 Crosswalk lighting ($85,000)');
    expect(recordedSms[0]!.body).not.toContain('[ES]');
  });
});

describe('handleSMSCommand transport log', () => {
  beforeEach(() => {
    resetRecordedSms();
  });

  const STORAGE_NUMBERS = {
    lister: '+15005550141',
    stranger: '+15005550142',
  } as const;

  const run = (event: ReturnType<typeof smsInboundEvent>) =>
    new InngestTestEngine({ function: handleSMSCommand }).execute({
      events: [event],
    });

  it('given a member texts INFO-HELP, then the inbound text and the reply land in the transport log', async ({
    task,
    onTestFinished,
  }) => {
    const fixture = new SmsCommandFixture(task.id, onTestFinished);
    const phone = parsePhoneNumber(STORAGE_NUMBERS.lister);
    const { authUserId } = await fixture.createPhoneOnlyAccount(phone);

    const { result } = await run(
      smsInboundEvent({
        from: STORAGE_NUMBERS.lister,
        to: null,
        keyword: 'info-help',
        messageSid: `SM-${task.id}-help`,
      }),
    );

    expect(result).toEqual({ message: 'command list sent' });
    const rows = await db.query.smsMessages.findMany({
      where: { counterpartE164: STORAGE_NUMBERS.lister },
      orderBy: { createdAt: 'asc' },
    });
    expect(rows.map((row) => row.direction)).toEqual(['inbound', 'outbound']);
    expect(rows[0]?.providerSid).toBe(`SM-${task.id}-help`);
    expect(rows[0]?.authUserId).toBe(authUserId);
  });

  it('given a stranger texts the line, then only an inbound transport row is written', async ({
    task,
    onTestFinished,
  }) => {
    const fixture = new SmsCommandFixture(task.id, onTestFinished);
    fixture.trackPhone(STORAGE_NUMBERS.stranger);

    const { result } = await run(
      smsInboundEvent({
        from: STORAGE_NUMBERS.stranger,
        to: null,
        keyword: 'show',
        messageSid: `SM-${task.id}-stranger`,
      }),
    );

    expect(result).toEqual({ message: 'unknown number, skipped' });
    const rows = await db.query.smsMessages.findMany({
      where: { counterpartE164: STORAGE_NUMBERS.stranger },
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      direction: 'inbound',
      authUserId: null,
      providerSid: `SM-${task.id}-stranger`,
    });
  });
});
