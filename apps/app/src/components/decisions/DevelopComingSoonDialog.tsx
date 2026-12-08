'use client';

import { useRequiredUser } from '@/utils/UserProvider';
import { requestFeatureInterest } from '@/utils/requestFeatureInterest';
import { getDecisionCommonProperties } from '@op/analytics/client-utils';
import type { ProcessInstance } from '@op/api/encoders';
import { logger } from '@op/logging/client';
import { Button } from '@op/sense/Button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@op/sense/Dialog';
import { Field, FieldLabel } from '@op/sense/Field';
import { Textarea } from '@op/sense/Textarea';
import { toast } from '@op/sense/Toast';
import { type ComponentType, useId, useState } from 'react';
import {
  LuCheck,
  LuEye,
  LuFileText,
  LuListPlus,
  LuLock,
  LuMerge,
  LuUsers,
} from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import { DevelopPlaceholderBadge } from './DevelopPlaceholderPhaseCard';
import { DEVELOP_PHASE_FEATURE_KEY } from './developPlaceholder';

type DevelopFeatureKey =
  | 'developFeatureExpandSubmissionsTitle'
  | 'developFeatureBuildProposalsTitle'
  | 'developFeatureCombineIdeasTitle'
  | 'developFeatureWorkingGroupsTitle'
  | 'developFeatureLockAnswersTitle'
  | 'developFeatureViewReviewsTitle';

interface DevelopComingSoonDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  instance: Pick<ProcessInstance, 'id' | 'profileId'>;
}

/** Tells an admin what develop phases will include and takes a request to get them sooner. */
export function DevelopComingSoonDialog({
  open,
  onOpenChange,
  instance,
}: DevelopComingSoonDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="gap-0 p-0 sm:max-w-xl">
        {/* The popup unmounts on close, so each open starts at the form. */}
        <DevelopComingSoonDialogBody instance={instance} />
      </DialogContent>
    </Dialog>
  );
}

const DEVELOP_FEATURES: {
  key: DevelopFeatureKey;
  Icon: ComponentType<{ className?: string; 'aria-hidden'?: boolean }>;
}[] = [
  { key: 'developFeatureExpandSubmissionsTitle', Icon: LuListPlus },
  { key: 'developFeatureBuildProposalsTitle', Icon: LuFileText },
  { key: 'developFeatureCombineIdeasTitle', Icon: LuMerge },
  { key: 'developFeatureWorkingGroupsTitle', Icon: LuUsers },
  { key: 'developFeatureLockAnswersTitle', Icon: LuLock },
  { key: 'developFeatureViewReviewsTitle', Icon: LuEye },
];

function DevelopComingSoonDialogBody({
  instance,
}: Pick<DevelopComingSoonDialogProps, 'instance'>) {
  const t = useTranslations('decisions');
  const tShared = useTranslations();
  const { user } = useRequiredUser();
  const commentId = useId();
  const [comment, setComment] = useState('');
  const [isSent, setIsSent] = useState(false);
  const trimmedComment = comment.trim();

  const handleContactClick = () => {
    const result = requestFeatureInterest({
      featureKey: DEVELOP_PHASE_FEATURE_KEY,
      comment: trimmedComment,
      userId: user.authUserId,
      properties: getDecisionCommonProperties({
        decisionInstanceId: instance.id,
        additionalProps: { profile_id: instance.profileId },
      }),
    });

    if (!result.ok) {
      logger.warn('Feature interest request was not captured', {
        featureKey: DEVELOP_PHASE_FEATURE_KEY,
        instanceId: instance.id,
      });
      toast.error(t('developComingSoonRequestError'));
      return;
    }

    setIsSent(true);
  };

  return (
    <div aria-live="polite" className="flex min-h-0 flex-1 flex-col">
      {isSent ? (
        <>
          <DialogHeader>
            <DialogTitle>{t('developComingSoonSentTitle')}</DialogTitle>
          </DialogHeader>
          <div className="flex items-start gap-3 px-6 pt-5 pb-6">
            <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-success-muted text-success">
              <LuCheck className="size-4" aria-hidden />
            </span>
            <p>
              {user.email
                ? t.rich('developComingSoonSentDescription', {
                    email: user.email,
                    strong: (chunks) => (
                      <strong className="font-strong">
                        <bdi>{chunks}</bdi>
                      </strong>
                    ),
                  })
                : t('developComingSoonSentDescriptionNoEmail')}
            </p>
          </div>
          <DialogFooter>
            <DialogClose render={<Button autoFocus />}>
              {tShared('Done')}
            </DialogClose>
          </DialogFooter>
        </>
      ) : (
        <>
          <DialogHeader>
            <div className="flex flex-wrap items-center gap-2.5">
              <DialogTitle>{t('developComingSoonTitle')}</DialogTitle>
              <DevelopPlaceholderBadge state="upcoming" />
            </div>
          </DialogHeader>
          <div className="flex flex-col gap-5 px-6 pt-5 pb-6">
            <DialogDescription>{t('developComingSoonIntro')}</DialogDescription>
            <ul
              aria-label={t('developComingSoonFeaturesLabel')}
              className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2"
            >
              {DEVELOP_FEATURES.map(({ key, Icon }) => (
                <li key={key} className="flex items-center gap-3">
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-accent text-accent-foreground">
                    <Icon className="size-4" aria-hidden />
                  </span>
                  <span className="text-sm font-strong">{t(key)}</span>
                </li>
              ))}
            </ul>
            <Field className="border-t pt-5">
              <FieldLabel htmlFor={commentId}>
                {t('developComingSoonRequestLabel')}
              </FieldLabel>
              <Textarea
                id={commentId}
                value={comment}
                onChange={(event) => setComment(event.target.value)}
                placeholder={t('developComingSoonRequestPlaceholder')}
              />
            </Field>
          </div>
          <DialogFooter>
            <DialogClose render={<Button variant="outline" />}>
              {tShared('Close')}
            </DialogClose>
            <Button disabled={!trimmedComment} onClick={handleContactClick}>
              {t('developComingSoonContactAction')}
            </Button>
          </DialogFooter>
        </>
      )}
    </div>
  );
}
