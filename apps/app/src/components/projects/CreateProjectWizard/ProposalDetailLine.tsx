'use client';

import type { ProjectProposalPrefill } from '@op/api/encoders';
import { useFormatter } from 'next-intl';
import { Fragment, type ReactNode } from 'react';

import { useTranslations } from '@/lib/i18n';

import { formatBudget } from '@/components/decisions/BudgetDisplay';

/**
 * The proposal's amount, categories, votes and submitter, as the results page
 * shows them. A part with no data is left out with its separator.
 */
export function ProposalDetailLine({
  proposal,
}: {
  proposal: ProjectProposalPrefill['proposal'];
}) {
  const t = useTranslations('projects.fromProposal');
  const format = useFormatter();
  const amount = proposal.budget ? formatBudget(proposal.budget) : null;
  const parts: Array<{ key: string; content: ReactNode }> = [];

  if (amount) {
    parts.push({ key: 'amount', content: amount });
  }

  if (proposal.categories.length > 0) {
    parts.push({
      key: 'categories',
      content: <bdi>{format.list(proposal.categories)}</bdi>,
    });
  }

  if (proposal.voteCount != null) {
    parts.push({
      key: 'votes',
      content: t('voteCount', { count: proposal.voteCount }),
    });
  }

  if (proposal.submittedBy) {
    parts.push({
      key: 'submittedBy',
      content: t.rich('submittedBy', {
        name: proposal.submittedBy.name,
        bdi: (chunks) => <bdi>{chunks}</bdi>,
      }),
    });
  }

  if (parts.length === 0) {
    return null;
  }

  return parts.map(({ key, content }, index) => (
    <Fragment key={key}>
      {index > 0 ? ' · ' : null}
      {content}
    </Fragment>
  ));
}
