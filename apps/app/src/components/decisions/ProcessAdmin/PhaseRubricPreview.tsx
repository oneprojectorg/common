'use client';

import type { ProcessNoun } from '@op/common/client';
import { Button } from '@op/sense/Button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@op/sense/Dialog';
import { LuEye } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import { RubricFormPreview } from '../Review/ReviewRubricForm';
import {
  type RubricTemplateSchema,
  getCriterionOrder,
} from '../rubricTemplate';

/** Opens the review form as a reviewer will see it, to try before it goes out. */
export function PhaseRubricPreview({
  noun,
  rubric,
  anonymousFeedback,
  isLocked,
}: {
  noun: ProcessNoun;
  rubric: RubricTemplateSchema;
  /** Whether reviewers can add feedback for the author. */
  anonymousFeedback: boolean;
  /** A past phase: its empty form has nothing left to add. */
  isLocked: boolean;
}) {
  const t = useTranslations();
  const hasFields = getCriterionOrder(rubric).length > 0;

  return (
    <Dialog>
      <DialogTrigger
        render={<Button variant="link" size="inline" className="text-label" />}
      >
        <LuEye className="size-3.5" aria-hidden />
        {t('decisions.processAdmin.rubricPreview')}
      </DialogTrigger>
      <DialogContent className="overflow-hidden sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>
            {t('decisions.processAdmin.rubricPreviewTitle')}
          </DialogTitle>
          <DialogDescription>
            {t('decisions.processAdmin.rubricPreviewDescription', { noun })}
          </DialogDescription>
        </DialogHeader>
        <div className="relative min-h-0 flex-1 overflow-y-auto px-6 py-4">
          {hasFields ? (
            <RubricFormPreview
              rubricTemplate={rubric}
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
        </div>
        <DialogFooter>
          <DialogClose render={<Button variant="outline" />}>
            {t('Close')}
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
