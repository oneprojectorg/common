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

import { type FormJsonSchema, getFormFields } from '../proposalFormSchema';
import { getProposalFormSources } from './proposalFormSources';

interface SourcesStatus {
  message: string;
  /** The count is for screen readers only; an empty list or a failed load is also shown. */
  isVisible: boolean;
}

/** Adds the questions of a submission form the admin built for another process. */
export function PhaseFormQuestionsDialog({
  processInstanceId,
  onChoose,
}: {
  processInstanceId: string;
  onChoose: (form: FormJsonSchema) => void;
}) {
  const t = useTranslations('decisions.processAdmin');
  const [open, setOpen] = useState(false);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        render={
          <Button
            variant="link"
            size="inline"
            className="self-start text-label"
          />
        }
      >
        <LuHistory className="size-3.5" aria-hidden />
        {t('formQuestionsReuse')}
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t('formQuestionsReuse')}</DialogTitle>
          <DialogDescription>
            {t('formQuestionsReuseDescription')}
          </DialogDescription>
        </DialogHeader>
        <FormSources
          processInstanceId={processInstanceId}
          onChoose={(form) => {
            setOpen(false);
            onChoose(form);
          }}
        />
      </DialogContent>
    </Dialog>
  );
}

/** Holds the live region outside the suspending list, so it is mounted before the outcome fills it. */
function FormSources({
  processInstanceId,
  onChoose,
}: {
  processInstanceId: string;
  onChoose: (form: FormJsonSchema) => void;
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
          default: () => <FormSourcesLoadError onStatusChange={setStatus} />,
        }}
      >
        <Suspense fallback={<FormSourcesSkeleton />}>
          <FormSourceList
            processInstanceId={processInstanceId}
            onChoose={onChoose}
            onStatusChange={setStatus}
          />
        </Suspense>
      </APIErrorBoundary>
    </div>
  );
}

function FormSourceList({
  processInstanceId,
  onChoose,
  onStatusChange,
}: {
  processInstanceId: string;
  onChoose: (form: FormJsonSchema) => void;
  onStatusChange: (status: SourcesStatus) => void;
}) {
  const t = useTranslations('decisions.processAdmin');
  const [data] = trpc.decision.listDecisionProfiles.useSuspenseQuery({
    limit: PAGE_LIMIT.max,
  });
  const phases = getProposalFormSources({
    decisions: data.items,
    currentProcessInstanceId: processInstanceId,
  });
  const [forms] = trpc.useSuspenseQueries((q) =>
    phases.map((phase) =>
      q.decision.getEffectiveProposalForm({
        processInstanceId: phase.processInstanceId,
        phaseId: phase.phaseId,
      }),
    ),
  );
  const sources = phases.flatMap((phase, index) => {
    const form = forms[index]?.formSchema?.schema;
    const questionCount = form ? getFormFields(form).length : 0;
    return form && questionCount > 0 ? [{ ...phase, form, questionCount }] : [];
  });
  const isEmpty = sources.length === 0;
  const message = isEmpty
    ? t('formQuestionsReuseEmpty')
    : t('formQuestionsReuseCount', { count: sources.length });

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
            onClick={() => onChoose(source.form)}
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
                <bdi>{source.phaseName}</bdi>
                <span>
                  {t('formQuestionCount', { count: source.questionCount })}
                </span>
              </span>
            </span>
          </Button>
        </li>
      ))}
    </ul>
  );
}

function FormSourcesLoadError({
  onStatusChange,
}: {
  onStatusChange: (status: SourcesStatus) => void;
}) {
  const t = useTranslations('decisions.processAdmin');
  const message = t('formQuestionsReuseLoadError');

  useEffect(() => {
    onStatusChange({ message, isVisible: true });
  }, [message, onStatusChange]);

  return null;
}

function FormSourcesSkeleton() {
  return (
    <div className="flex flex-col gap-2">
      <Skeleton className="h-16 w-full" />
      <Skeleton className="h-16 w-full" />
    </div>
  );
}
