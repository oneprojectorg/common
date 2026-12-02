'use client';

import { APIErrorBoundary } from '@/utils/APIErrorBoundary';
import { trpc } from '@op/api/client';
import type { PhaseRules } from '@op/api/encoders';
import { resolveReviewSettings } from '@op/common/client';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@op/sense/AlertDialog';
import { Button } from '@op/sense/Button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@op/sense/Dialog';
import { OptionBox } from '@op/sense/OptionBox';
import { RadioGroup, RadioGroupItem } from '@op/sense/RadioGroup';
import { Suspense, useId, useState } from 'react';

import { useTranslations } from '@/lib/i18n';

import type { ReviewsConfig } from './PhaseOptionsCard';
import { SettingsCard } from './ProcessAdminPhaseSettings';

type ReviewProgress = 'none' | 'started' | 'unknown';

type ReviewAllocationProps = {
  rules: PhaseRules;
  savedRules: PhaseRules;
  /** The process-wide review settings older decisions keep; a policy the phase leaves unset falls back to them. */
  reviewsConfig: ReviewsConfig;
  disabled: boolean;
  onChange: (patch: PhaseRules) => void;
};

const REVIEW_ALLOCATION_MODES = [
  'open',
  'evenly',
  'group',
  'groupEvenly',
  'manual',
] as const;

type ReviewAllocationMode = (typeof REVIEW_ALLOCATION_MODES)[number];

const MODE_RULES = {
  open: { policy: 'full_coverage', scope: 'all' },
  evenly: { policy: 'single_reviewer', scope: 'all' },
  group: { policy: 'full_coverage', scope: 'by_category' },
  groupEvenly: { policy: 'single_reviewer', scope: 'by_category' },
  manual: { policy: 'none', scope: 'all' },
} satisfies Record<ReviewAllocationMode, PhaseRules['reviews']>;

export function ReviewAllocationCard({
  processInstanceId,
  phaseId,
  isCurrentPhase,
  ...props
}: ReviewAllocationProps & {
  processInstanceId: string;
  phaseId: string;
  /** Only the current phase can hold reviews, so only it is checked for finished ones. */
  isCurrentPhase: boolean;
}) {
  if (!isCurrentPhase) {
    return <ReviewAllocation {...props} reviewProgress="none" />;
  }

  return (
    <APIErrorBoundary
      fallbacks={{
        default: () => <ReviewAllocation {...props} reviewProgress="unknown" />,
      }}
    >
      <Suspense
        fallback={
          <ReviewAllocation {...props} disabled reviewProgress="unknown" />
        }
      >
        <CurrentPhaseReviewAllocationSuspense
          {...props}
          processInstanceId={processInstanceId}
          phaseId={phaseId}
        />
      </Suspense>
    </APIErrorBoundary>
  );
}

function CurrentPhaseReviewAllocationSuspense({
  processInstanceId,
  phaseId,
  ...props
}: ReviewAllocationProps & { processInstanceId: string; phaseId: string }) {
  const [hasFinishedReviews] =
    trpc.decision.listPhaseReviewAssignments.useSuspenseQuery(
      { processInstanceId, phaseId },
      {
        select: (assignments) =>
          assignments.reviewers.some((reviewer) => reviewer.submittedCount > 0),
      },
    );

  return (
    <ReviewAllocation
      {...props}
      reviewProgress={hasFinishedReviews ? 'started' : 'none'}
    />
  );
}

function ReviewAllocation({
  rules,
  savedRules,
  reviewsConfig,
  disabled,
  reviewProgress,
  onChange,
}: ReviewAllocationProps & { reviewProgress: ReviewProgress }) {
  const t = useTranslations('decisions.processAdmin');
  const tShared = useTranslations();
  const mode = getReviewAllocationMode(rules, reviewsConfig);
  const savedMode = getReviewAllocationMode(savedRules, reviewsConfig);
  const [isChoosing, setIsChoosing] = useState(false);
  const [choice, setChoice] = useState(mode);
  const [isConfirming, setIsConfirming] = useState(false);
  const optionIdPrefix = useId();
  const questionId = useId();
  const confirmKey =
    reviewProgress === 'unknown' ? 'reviewsUnchecked' : 'reviewsStarted';

  const apply = () => {
    onChange(getModePatch(choice, savedRules, reviewsConfig));
    setIsChoosing(false);
    setIsConfirming(false);
  };

  return (
    <SettingsCard title={t('reviewAllocationTitle')}>
      <div aria-live="polite" className="flex flex-col gap-1">
        <p className="font-medium">{t(`reviewAllocationMode.${mode}`)}</p>
        <p className="text-sm text-muted-foreground">
          {t(`reviewAllocationMode.${mode}Description`)}
        </p>
      </div>
      <Button
        variant="link"
        className="self-start px-0"
        disabled={disabled}
        aria-label={t('reviewAllocationChangeLabel')}
        onClick={() => {
          setChoice(mode);
          setIsChoosing(true);
        }}
      >
        {tShared('Change')}
      </Button>
      <Dialog open={isChoosing} onOpenChange={setIsChoosing}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('reviewAllocationTitle')}</DialogTitle>
          </DialogHeader>
          <div className="flex flex-col gap-3 px-6 py-4">
            <p id={questionId} className="text-muted-foreground">
              {t('reviewAllocationQuestion')}
            </p>
            <RadioGroup
              value={choice}
              onValueChange={(value) => {
                const next = REVIEW_ALLOCATION_MODES.find(
                  (candidate) => candidate === value,
                );
                if (next) {
                  setChoice(next);
                }
              }}
              aria-labelledby={questionId}
              className="gap-3"
            >
              {REVIEW_ALLOCATION_MODES.map((option) => (
                <OptionBox
                  key={option}
                  htmlFor={`${optionIdPrefix}-${option}`}
                  control={
                    <RadioGroupItem
                      id={`${optionIdPrefix}-${option}`}
                      value={option}
                    />
                  }
                  label={t(`reviewAllocationMode.${option}`)}
                  description={t(`reviewAllocationMode.${option}Description`)}
                  className="rounded-xl p-4"
                />
              ))}
            </RadioGroup>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsChoosing(false)}>
              {tShared('Cancel')}
            </Button>
            <Button
              disabled={choice === mode}
              onClick={() => {
                if (reviewProgress !== 'none' && choice !== savedMode) {
                  setIsConfirming(true);
                } else {
                  apply();
                }
              }}
            >
              {tShared('Done')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <AlertDialog open={isConfirming} onOpenChange={setIsConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t(`${confirmKey}Title`)}</AlertDialogTitle>
            <AlertDialogDescription>
              {t(`${confirmKey}Description`)}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>
              {t('reviewsStartedKeepAction')}
            </AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={apply}>
              {t('reviewsStartedChangeAction')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </SettingsCard>
  );
}

export function getReviewAllocationMode(
  rules: PhaseRules,
  reviewsConfig: ReviewsConfig,
): ReviewAllocationMode {
  const { policy, scope } = resolveReviewSettings(
    { config: reviewsConfig, phases: [{ phaseId: 'phase', rules }] },
    'phase',
  );
  if (policy === 'none') {
    return 'manual';
  }
  if (scope === 'by_category') {
    return policy === 'single_reviewer' ? 'groupEvenly' : 'group';
  }
  return policy === 'single_reviewer' ? 'evenly' : 'open';
}

/** Choosing the saved mode restores the saved rules as they were stored, so it is not an edit. */
function getModePatch(
  mode: ReviewAllocationMode,
  savedRules: PhaseRules,
  reviewsConfig: ReviewsConfig,
): PhaseRules {
  if (mode === getReviewAllocationMode(savedRules, reviewsConfig)) {
    return {
      reviews: {
        policy: savedRules.reviews?.policy,
        scope: savedRules.reviews?.scope,
      },
    };
  }
  return { reviews: MODE_RULES[mode] };
}
