'use client';

import { APIErrorBoundary } from '@/utils/APIErrorBoundary';
import { trpc } from '@op/api/client';
import { Button } from '@op/sense/Button';
import { Card, CardContent, CardHeader, CardTitle } from '@op/sense/Card';
import { Dialog } from '@op/sense/Dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@op/sense/DropdownMenu';
import { ProfileAvatar } from '@op/sense/ProfileAvatar';
import { ProfileItem } from '@op/sense/ProfileItem';
import { Skeleton } from '@op/sense/Skeleton';
import { Suspense, useMemo, useState } from 'react';
import { LuEllipsisVertical, LuPencil } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import { ManageAssignmentsDialogContent } from '../ReviewAssignments/ManageAssignmentsDialog';
import {
  type ReviewerRow,
  buildReviewerRows,
} from '../ReviewAssignments/buildReviewerRows';
import { useLastOpenId } from '../useLastOpenId';

type PhaseReviewersCardProps = {
  processInstanceId: string;
  phaseId: string;
  disabled: boolean;
};

export function PhaseReviewersCard(props: PhaseReviewersCardProps) {
  const t = useTranslations('decisions');

  return (
    <Card className="shadow-none">
      <CardHeader>
        <CardTitle>{t('review.reviewersHeading')}</CardTitle>
      </CardHeader>
      <CardContent>
        <APIErrorBoundary
          fallbacks={{
            default: () => (
              <p className="text-muted-foreground">
                {t('review.loadAssignmentsError')}
              </p>
            ),
          }}
        >
          <Suspense
            fallback={
              <div className="flex flex-col gap-3" aria-hidden>
                <Skeleton className="h-12 w-full" />
                <Skeleton className="h-12 w-full" />
              </div>
            }
          >
            <ReviewerList {...props} />
          </Suspense>
        </APIErrorBoundary>
      </CardContent>
    </Card>
  );
}

function ReviewerList({
  processInstanceId,
  phaseId,
  disabled,
}: PhaseReviewersCardProps) {
  const t = useTranslations('decisions.review');
  const [data] = trpc.decision.listPhaseReviewAssignments.useSuspenseQuery({
    processInstanceId,
    phaseId,
  });
  const { rows } = useMemo(
    () =>
      buildReviewerRows(data.reviewers, data.eligibleReviewers, data.proposals),
    [data.reviewers, data.eligibleReviewers, data.proposals],
  );
  const [editReviewerId, setEditReviewerId] = useState<string | null>(null);
  const shownEditReviewerId = useLastOpenId(editReviewerId);

  if (rows.length === 0) {
    return (
      <div className="flex flex-col gap-1">
        <p className="font-medium">{t('noReviewers')}</p>
        <p className="text-sm text-muted-foreground">{t('noReviewersHint')}</p>
      </div>
    );
  }

  return (
    <>
      <ul className="flex flex-col divide-y divide-border">
        {rows.map((row) => (
          <ReviewerListItem
            key={row.profile.id}
            row={row}
            disabled={disabled}
            onEditAssignments={() => setEditReviewerId(row.profile.id)}
          />
        ))}
      </ul>
      <Dialog
        open={editReviewerId !== null}
        onOpenChange={(open) => {
          if (!open) {
            setEditReviewerId(null);
          }
        }}
      >
        {shownEditReviewerId ? (
          <ManageAssignmentsDialogContent
            processInstanceId={processInstanceId}
            phaseId={phaseId}
            reviewerProfileId={shownEditReviewerId}
            onSaved={() => setEditReviewerId(null)}
          />
        ) : null}
      </Dialog>
    </>
  );
}

function ReviewerListItem({
  row,
  disabled,
  onEditAssignments,
}: {
  row: ReviewerRow;
  disabled: boolean;
  onEditAssignments: () => void;
}) {
  const t = useTranslations('decisions.review');

  return (
    <li className="flex items-center gap-3 py-3">
      <ProfileItem
        className="min-w-0 flex-1"
        avatar={<ProfileAvatar name={row.label} alt={row.label} />}
        title={row.label}
        titleClassName="font-normal"
        description={
          row.assignedCount === 0
            ? t('nothingAssignedStatus')
            : t('submittedOfAssigned', {
                submitted: row.submittedCount,
                assigned: row.assignedCount,
              })
        }
      />
      {disabled || !row.isEligible ? null : (
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={t('moreActionsForReviewer', { name: row.label })}
              />
            }
          >
            <LuEllipsisVertical className="size-4" />
          </DropdownMenuTrigger>
          <DropdownMenuContent side="bottom" align="end" className="min-w-44">
            <DropdownMenuItem onClick={onEditAssignments}>
              <LuPencil />
              {t('editAssignmentsAction')}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </li>
  );
}
