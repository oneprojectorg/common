'use client';

import { isolateBidi } from '@/utils/isolateBidi';
import { Button } from '@op/sense/Button';
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@op/sense/Empty';
import { LuLeaf } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

interface NoProposalsInTermProps {
  /** The voter's taxonomy term label. */
  term: string;
  /** Moves the reader to the tab with every proposal. */
  onShowAll: () => void;
}

/**
 * The ballot tab scoped to the voter's term, when the term holds nothing yet.
 * The way out is the other tab, not "clear filters": the scope is the voter's
 * own enrolment, which nothing here can clear.
 */
export const NoProposalsInTerm = ({
  term,
  onShowAll,
}: NoProposalsInTermProps) => {
  const t = useTranslations('decisions.proposals');

  return (
    <Empty className="border-0">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <LuLeaf className="size-6" />
        </EmptyMedia>
        <EmptyTitle>
          {t('noProposalsInCategoryTitle', { term: isolateBidi(term) })}
        </EmptyTitle>
        <EmptyDescription>
          {t('noProposalsInCategoryDescription')}
        </EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Button variant="link" size="inline" onClick={onShowAll}>
          {t('viewAllProposalsAction')}
        </Button>
      </EmptyContent>
    </Empty>
  );
};
