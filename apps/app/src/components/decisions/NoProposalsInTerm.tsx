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
  term: string;
  onShowAll: () => void;
}

// The way out is the other tab, not "clear filters": the term comes from the
// voter's enrolment.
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
