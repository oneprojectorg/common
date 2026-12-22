'use client';

import { trpc } from '@op/api/client';
import { Button } from '@op/sense/Button';
import { DialogDescription, DialogTitle } from '@op/sense/Dialog';
import { type ReactNode, useEffect } from 'react';
import { LuCheck } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import type { VoterEnrolmentStep } from './voterEnrolmentAnalytics';

interface EnrolmentSuccessStepProps {
  instanceId: string;
  onStepViewed: (step: VoterEnrolmentStep) => void;
  /** "Start voting": closes the dialog onto the voter's ballot. */
  onDone: () => void;
}

/** Confirms the registration and names the term the ballot was placed in. */
export const EnrolmentSuccessStep = ({
  instanceId,
  onStepViewed,
  onDone,
}: EnrolmentSuccessStepProps) => {
  const t = useTranslations('decisions.voterEnrolment');
  const [{ enrolment }] = trpc.decision.getVoterEnrolment.useSuspenseQuery({
    processInstanceId: instanceId,
  });

  useEffect(() => {
    onStepViewed('success');
  }, [onStepViewed]);

  const termLabel = enrolment?.termLabel;

  return (
    <div className="flex flex-col items-center gap-6 px-6 py-8 text-center">
      <div className="flex flex-col items-center gap-3">
        <div
          aria-hidden
          className="flex size-10 items-center justify-center rounded-full bg-success-muted"
        >
          <LuCheck className="size-5 text-success" />
        </div>
        <DialogTitle>{t('successTitle')}</DialogTitle>
        <DialogDescription>
          {termLabel
            ? t.rich('successWithTerm', {
                termLabel,
                bdi: (chunks: ReactNode) => <bdi>{chunks}</bdi>,
              })
            : t('successWithoutTerm')}
        </DialogDescription>
      </div>
      <Button className="w-full" onClick={onDone}>
        {t('startVotingAction')}
      </Button>
    </div>
  );
};
