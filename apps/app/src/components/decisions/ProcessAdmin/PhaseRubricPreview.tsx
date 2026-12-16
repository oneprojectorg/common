'use client';

import type { ProcessNoun } from '@op/common/client';

import { useTranslations } from '@/lib/i18n';

import { RubricFormPreview } from '../Review/ReviewRubricForm';
import { type FormJsonSchema, getCriterionOrder } from '../reviewFormSchema';
import { PhasePreviewDialog } from './PhasePreviewDialog';

/** Opens the review form as a reviewer will see it, to try before it goes out. */
export function PhaseRubricPreview({
  noun,
  rubric,
  anonymousFeedback,
  isLocked,
}: {
  noun: ProcessNoun;
  rubric: FormJsonSchema;
  /** Whether reviewers can add feedback for the author. */
  anonymousFeedback: boolean;
  /** A past phase: its empty form has nothing left to add. */
  isLocked: boolean;
}) {
  const t = useTranslations();
  const hasFields = getCriterionOrder(rubric).length > 0;

  return (
    <PhasePreviewDialog
      formWidth="review"
      title={t('decisions.processAdmin.rubricPreviewTitle')}
      description={t('decisions.processAdmin.rubricPreviewDescription', {
        noun,
      })}
    >
      {hasFields ? (
        <RubricFormPreview
          reviewFormSchema={rubric}
          anonymousFeedback={anonymousFeedback}
        />
      ) : (
        <p className="text-muted-foreground">
          {t(
            isLocked
              ? 'decisions.processAdmin.rubricEmptyLockedDescription'
              : 'decisions.processAdmin.rubricEmptyDescription',
          )}
        </p>
      )}
    </PhasePreviewDialog>
  );
}
