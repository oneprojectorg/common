import { logger } from '@op/logging';
import type { TranslatableEntry } from '@op/translation';

import type {
  SmsBallotRead,
  SmsPrepared,
} from '../decision/sms/prepareSmsCommand';
import type { SmsBallotSummary } from '../decision/sms/smsBallot';
import type { SmsBallotPage } from '../decision/sms/smsBallotBrowse';
import { toSmsCopyLocale } from '../sms/smsCopyLocale';
import type { SupportedLocale } from './locales';
import { runTranslateBatch } from './runTranslateBatch';

export async function translateSmsTexts({
  entries,
  locale,
}: {
  entries: TranslatableEntry[];
  locale: SupportedLocale;
}): Promise<Record<string, string>> {
  const texts = Object.fromEntries(
    entries.map((entry) => [entry.contentKey, entry.text]),
  );
  const translatable = entries.filter((entry) => entry.text.trim() !== '');
  if (toSmsCopyLocale(locale) !== 'es' || translatable.length === 0) {
    return texts;
  }
  try {
    const results = await runTranslateBatch(translatable, 'es');
    for (const result of results) {
      texts[result.contentKey] = result.translatedText;
    }
  } catch (error) {
    logger.error('SMS content translation failed; sending the source text', {
      error,
    });
  }
  return texts;
}

export async function translateSmsProposalTitles({
  proposals,
  locale,
}: {
  proposals: ReadonlyArray<{ id: string; title: string }>;
  locale: SupportedLocale;
}): Promise<Record<string, string>> {
  const titles = await translateSmsTexts({
    entries: proposals.map((proposal) => ({
      contentKey: `proposal:${proposal.id}:title`,
      text: proposal.title,
    })),
    locale,
  });
  return Object.fromEntries(
    proposals.map((proposal) => [
      proposal.id,
      titles[`proposal:${proposal.id}:title`] ?? proposal.title,
    ]),
  );
}

export async function translateSmsProposalInfo<
  T extends { id: string; title: string; summary: string | null },
>({ proposal, locale }: { proposal: T; locale: SupportedLocale }): Promise<T> {
  const titleKey = `proposal:${proposal.id}:title`;
  const summaryKey = `proposal:${proposal.id}:summary`;
  const texts = await translateSmsTexts({
    entries: [
      { contentKey: titleKey, text: proposal.title },
      ...(proposal.summary
        ? [{ contentKey: summaryKey, text: proposal.summary }]
        : []),
    ],
    locale,
  });
  return {
    ...proposal,
    title: texts[titleKey] ?? proposal.title,
    summary: proposal.summary
      ? (texts[summaryKey] ?? proposal.summary)
      : proposal.summary,
  };
}

export async function translateSmsAttestation({
  instanceId,
  attestation,
  locale,
}: {
  instanceId: string;
  attestation: string;
  locale: SupportedLocale;
}): Promise<string> {
  const contentKey = `enrolment:${instanceId}:attestation`;
  const texts = await translateSmsTexts({
    entries: [{ contentKey, text: attestation }],
    locale,
  });
  return texts[contentKey] ?? attestation;
}

const retitle = <T extends { id: string; title: string }>(
  items: ReadonlyArray<T>,
  titles: Record<string, string>,
): T[] =>
  items.map((item) => ({ ...item, title: titles[item.id] ?? item.title }));

export async function translateSmsBallotPage({
  page,
  locale,
}: {
  page: SmsBallotPage;
  locale: SupportedLocale;
}): Promise<SmsBallotPage> {
  const titles = await translateSmsProposalTitles({
    proposals: page.items,
    locale,
  });
  return { ...page, items: retitle(page.items, titles) };
}

export async function translateSmsBallotSummary({
  summary,
  locale,
}: {
  summary: SmsBallotSummary;
  locale: SupportedLocale;
}): Promise<SmsBallotSummary> {
  const titles = await translateSmsProposalTitles({
    proposals: summary.picks,
    locale,
  });
  return { ...summary, picks: retitle(summary.picks, titles) };
}

const translateRead = async <T>(
  read: SmsBallotRead<T>,
  translate: (value: T) => Promise<T>,
): Promise<SmsBallotRead<T>> =>
  read.ok ? { ok: true, value: await translate(read.value) } : read;

export async function translateSmsPrepared({
  prepared,
  locale,
}: {
  prepared: SmsPrepared;
  locale: SupportedLocale;
}): Promise<SmsPrepared> {
  switch (prepared.command) {
    case 'show':
      return prepared;
    case 'ballot-summary': {
      const { data } = prepared;
      return data.kind === 'summary'
        ? {
            command: prepared.command,
            data: {
              ...data,
              read: await translateRead(data.read, (summary) =>
                translateSmsBallotSummary({ summary, locale }),
              ),
            },
          }
        : prepared;
    }
    case 'proposals': {
      const { data } = prepared;
      return data.kind === 'page'
        ? {
            command: prepared.command,
            data: {
              ...data,
              page: await translateRead(data.page, (page) =>
                translateSmsBallotPage({ page, locale }),
              ),
            },
          }
        : prepared;
    }
    case 'more': {
      const { data } = prepared;
      return data.kind === 'page'
        ? {
            command: prepared.command,
            data: {
              ...data,
              page: await translateRead(data.page, (page) =>
                translateSmsBallotPage({ page, locale }),
              ),
            },
          }
        : prepared;
    }
    case 'info': {
      const { data } = prepared;
      return data.kind === 'proposal'
        ? {
            command: prepared.command,
            data: {
              ...data,
              proposal: await translateSmsProposalInfo({
                proposal: data.proposal,
                locale,
              }),
            },
          }
        : prepared;
    }
    case 'free-text': {
      const { data } = prepared;
      return data.kind === 'awaiting_address'
        ? {
            command: prepared.command,
            data: {
              ...data,
              attestation: await translateSmsAttestation({
                instanceId: data.instanceId,
                attestation: data.attestation,
                locale,
              }),
            },
          }
        : prepared;
    }
  }
}
