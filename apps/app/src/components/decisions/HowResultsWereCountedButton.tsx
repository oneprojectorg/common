'use client';

import { trpc } from '@op/api/client';
import { Button } from '@op/sense/Button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogTitle,
  DialogTrigger,
} from '@op/sense/Dialog';

import { useTranslations } from '@/lib/i18n';

import { RankedCountExample } from './RankedCountIntroDialog';

export const HowResultsWereCountedButton = ({
  instanceId,
  className,
}: {
  instanceId: string;
  className?: string;
}) => {
  const t = useTranslations('decisions');
  const [{ isCountedByPoints }] =
    trpc.decision.getInstanceResults.useSuspenseQuery({ instanceId });

  if (!isCountedByPoints) {
    return null;
  }

  return (
    <Dialog>
      <DialogTrigger
        render={<Button variant="secondary" className={className} />}
      >
        {t('howResultsCountedAction')}
      </DialogTrigger>
      <DialogContent showCloseButton={false}>
        <DialogTitle className="px-6 pt-8 pb-4 text-center">
          {t('pointsOrderTitle')}
        </DialogTitle>
        <div className="flex flex-col gap-6 px-6 pt-2 pb-6">
          <RankedCountExample />
        </div>
        <div className="flex px-6 pb-6">
          <DialogClose render={<Button variant="outline" className="w-full" />}>
            {t('seeResultsAction')}
          </DialogClose>
        </div>
      </DialogContent>
    </Dialog>
  );
};
