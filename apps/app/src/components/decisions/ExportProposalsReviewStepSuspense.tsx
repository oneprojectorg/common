'use client';

import { Badge } from '@op/sense/Badge';
import { Button } from '@op/sense/Button';
import {
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@op/sense/Dialog';
import {
  Item,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemTitle,
} from '@op/sense/Item';
import { useLocale } from 'next-intl';
import type { ReactNode } from 'react';

import { useTranslations } from '@/lib/i18n';

import {
  ExportRunTruncationNotice,
  focusIfFocusWasLost,
} from './ExportProposalsDialog';
import type { ProposalExportScope } from './proposals/proposalExportScope';
import type { ExportProposalsRunState } from './useExportProposalsRun';
import { useListedProposalExportFields } from './useListedProposalExportFields';

interface ExportProposalsReviewStepSuspenseProps {
  processInstanceId: string;
  phaseId: string;
  run: ExportProposalsRunState;
  /** Proposals in this phase. Omit while unknown for no count. */
  proposalCount?: number;
  proposalScope: ProposalExportScope;
  isChoosingFields: boolean;
  chosenFieldKeys: ReadonlySet<string>;
  /** Translated names of the extras the file carries. Omit when the dialog offers none. */
  includedExtraLabels?: readonly string[];
  /** Shown above the footer. Omit for none. */
  notice?: ReactNode;
  onBack: () => void;
  primaryAction: ReactNode;
}

export const ExportProposalsReviewStepSuspense = ({
  processInstanceId,
  phaseId,
  run,
  proposalCount,
  proposalScope,
  isChoosingFields,
  chosenFieldKeys,
  includedExtraLabels,
  notice,
  onBack,
  primaryAction,
}: ExportProposalsReviewStepSuspenseProps) => {
  const t = useTranslations();
  const locale = useLocale();
  const fields = useListedProposalExportFields({ processInstanceId, phaseId });
  const chosenFields = isChoosingFields
    ? fields.filter((field) => field.locked || chosenFieldKeys.has(field.key))
    : fields;
  const isEveryFieldChosen = chosenFields.length === fields.length;

  let proposalsDescription = t('decisions.proposals.exportAllProposalsOption');
  if (proposalScope.choice === 'selected') {
    proposalsDescription = t('decisions.proposals.exportPickedProposalsCount', {
      count: proposalScope.pickedIds.size,
    });
  } else if (proposalCount != null) {
    proposalsDescription = t(
      'decisions.proposals.exportReviewAllProposalsCount',
      { count: proposalCount },
    );
  }

  return (
    <>
      <DialogHeader className="gap-1 border-b-0 p-0 pe-9">
        <DialogTitle
          ref={focusIfFocusWasLost}
          tabIndex={-1}
          className="outline-none"
        >
          {t('decisions.proposals.exportReviewTitle')}
        </DialogTitle>
        <DialogDescription>
          {t('decisions.proposals.exportReviewDescription')}
        </DialogDescription>
      </DialogHeader>
      <ItemGroup>
        <ExportReviewRow
          title={t('decisions.proposals.exportReviewProposalsLabel')}
          description={proposalsDescription}
        />
        <ExportReviewRow
          title={t('decisions.proposals.exportFieldsLabel')}
          description={
            isEveryFieldChosen
              ? t('decisions.proposals.exportReviewAllFieldsCount', {
                  count: fields.length,
                })
              : t('decisions.proposals.exportChosenFieldsCount', {
                  chosen: chosenFields.length,
                  total: fields.length,
                })
          }
        >
          {isEveryFieldChosen ? null : (
            <ul
              aria-label={t('decisions.proposals.exportChosenFieldsListLabel')}
              className="flex flex-wrap gap-1.5"
            >
              {chosenFields.map((field) => (
                <Badge key={field.key} variant="secondary" render={<li />}>
                  <bdi>{field.label}</bdi>
                </Badge>
              ))}
            </ul>
          )}
        </ExportReviewRow>
        {includedExtraLabels ? (
          <ExportReviewRow
            title={t('decisions.proposals.exportIncludeLabel')}
            description={
              includedExtraLabels.length > 0
                ? new Intl.ListFormat(locale, {
                    type: 'unit',
                    style: 'short',
                  }).format(includedExtraLabels)
                : t('decisions.proposals.exportReviewProposalsOnly')
            }
          />
        ) : null}
      </ItemGroup>
      {notice}
      <ExportRunTruncationNotice run={run} />
      <DialogFooter className="bg-popover px-0 pt-4 pb-0">
        <Button variant="ghost" onClick={onBack}>
          {t('Back')}
        </Button>
        {primaryAction}
      </DialogFooter>
    </>
  );
};

const ExportReviewRow = ({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children?: ReactNode;
}) => (
  <Item variant="outline" role="listitem">
    <ItemContent>
      <ItemTitle>{title}</ItemTitle>
      <ItemDescription>{description}</ItemDescription>
      {children}
    </ItemContent>
  </Item>
);
