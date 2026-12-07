'use client';

import { APIErrorBoundary } from '@/utils/APIErrorBoundary';
import { trpc } from '@op/api/client';
import { PAGE_LIMIT } from '@op/common/client';
import { Button } from '@op/sense/Button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@op/sense/Dialog';
import { Skeleton } from '@op/sense/Skeleton';
import { Suspense, useEffect, useState } from 'react';
import { LuClipboardList, LuHistory } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import type { RubricTemplateSchema } from '../rubricTemplate';
import { getRubricSources } from './rubricSources';

interface SourcesStatus {
  message: string;
  /** The count is for screen readers only; an empty list or a failed load is also shown. */
  isVisible: boolean;
}

/** Starts an empty review form from one the admin built for another process. */
export function PhaseRubricReuseDialog({
  processInstanceId,
  onChoose,
}: {
  processInstanceId: string;
  onChoose: (rubric: RubricTemplateSchema) => void;
}) {
  const t = useTranslations('decisions.processAdmin');
  const [open, setOpen] = useState(false);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        render={<Button variant="link" size="inline" className="text-label" />}
      >
        <LuHistory className="size-3.5" aria-hidden />
        {t('rubricReuse')}
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t('rubricReuse')}</DialogTitle>
          <DialogDescription>{t('rubricReuseDescription')}</DialogDescription>
        </DialogHeader>
        <RubricSources
          processInstanceId={processInstanceId}
          onChoose={(rubric) => {
            setOpen(false);
            onChoose(rubric);
          }}
        />
      </DialogContent>
    </Dialog>
  );
}

/** Holds the live region outside the suspending list, so it is mounted before the outcome fills it. */
function RubricSources({
  processInstanceId,
  onChoose,
}: {
  processInstanceId: string;
  onChoose: (rubric: RubricTemplateSchema) => void;
}) {
  const [status, setStatus] = useState<SourcesStatus | null>(null);

  return (
    <div className="px-6 pt-2 pb-6">
      <p
        role="status"
        className={status?.isVisible ? 'text-muted-foreground' : 'sr-only'}
      >
        {status?.message}
      </p>
      <APIErrorBoundary
        fallbacks={{
          default: () => <RubricSourcesLoadError onStatusChange={setStatus} />,
        }}
      >
        <Suspense fallback={<RubricSourcesSkeleton />}>
          <RubricSourceList
            processInstanceId={processInstanceId}
            onChoose={onChoose}
            onStatusChange={setStatus}
          />
        </Suspense>
      </APIErrorBoundary>
    </div>
  );
}

function RubricSourceList({
  processInstanceId,
  onChoose,
  onStatusChange,
}: {
  processInstanceId: string;
  onChoose: (rubric: RubricTemplateSchema) => void;
  onStatusChange: (status: SourcesStatus) => void;
}) {
  const t = useTranslations('decisions.processAdmin');
  const [data] = trpc.decision.listDecisionProfiles.useSuspenseQuery({
    limit: PAGE_LIMIT.max,
  });
  const sources = getRubricSources({
    decisions: data.items,
    currentProcessInstanceId: processInstanceId,
  });
  const isEmpty = sources.length === 0;
  const message = isEmpty
    ? t('rubricReuseEmpty')
    : t('rubricReuseCount', { count: sources.length });

  useEffect(() => {
    onStatusChange({ message, isVisible: isEmpty });
  }, [message, isEmpty, onStatusChange]);

  if (isEmpty) {
    return null;
  }

  return (
    <ul className="flex flex-col gap-2">
      {sources.map((source) => (
        <li key={source.key}>
          <Button
            variant="outline"
            className="h-auto w-full justify-start gap-3 p-3 text-start"
            onClick={() => onChoose(source.rubric)}
          >
            <LuClipboardList className="size-4 shrink-0" aria-hidden />
            <span className="flex min-w-0 flex-col">
              <span
                dir="auto"
                className="truncate font-strong ltr:text-left rtl:text-right"
              >
                {source.processName}
              </span>
              <span className="flex flex-wrap gap-x-2 font-normal text-muted-foreground">
                {source.phaseName ? <bdi>{source.phaseName}</bdi> : null}
                <span>
                  {t('rubricFieldCount', { count: source.fieldCount })}
                </span>
              </span>
            </span>
          </Button>
        </li>
      ))}
    </ul>
  );
}

function RubricSourcesLoadError({
  onStatusChange,
}: {
  onStatusChange: (status: SourcesStatus) => void;
}) {
  const t = useTranslations('decisions.processAdmin');
  const message = t('rubricReuseLoadError');

  useEffect(() => {
    onStatusChange({ message, isVisible: true });
  }, [message, onStatusChange]);

  return null;
}

function RubricSourcesSkeleton() {
  return (
    <div className="flex flex-col gap-2">
      <Skeleton className="h-16 w-full" />
      <Skeleton className="h-16 w-full" />
    </div>
  );
}
