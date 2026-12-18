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

import { type FormJsonSchema, getQuestionsToAdd } from '../proposalFormSchema';
import { trackFormQuestionsCopied } from './formQuestionsAnalytics';
import {
  type ProposalFormSource,
  getProposalFormSources,
} from './proposalFormSources';

interface FormSource extends ProposalFormSource {
  form: FormJsonSchema;
  questionCount: number;
}

interface SourcesStatus {
  message: string;
  /** The count is for screen readers only; an empty list or a failed load is also shown. */
  isVisible: boolean;
}

/** Adds the questions of a submission form the admin built for another process. */
export function PhaseFormQuestionsDialog({
  processInstanceId,
  form,
  onChoose,
}: {
  processInstanceId: string;
  form: FormJsonSchema;
  onChoose: (source: FormJsonSchema) => void;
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
          form={form}
          onChoose={(source) => {
            setOpen(false);
            onChoose(source.form);
            trackFormQuestionsCopied({
              processInstanceId,
              sourceProcessInstanceId: source.processInstanceId,
              questionCount: source.questionCount,
            });
          }}
        />
      </DialogContent>
    </Dialog>
  );
}

/** Holds the live region outside the suspending list, so it is mounted before the outcome fills it. */
function FormSources({
  processInstanceId,
  form,
  onChoose,
}: {
  processInstanceId: string;
  form: FormJsonSchema;
  onChoose: (source: FormSource) => void;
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
            form={form}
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
  form,
  onChoose,
  onStatusChange,
}: {
  processInstanceId: string;
  form: FormJsonSchema;
  onChoose: (source: FormSource) => void;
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
  const sources = phases.flatMap((phase, index): FormSource[] => {
    const source = forms[index]?.formSchema?.schema;
    const questionCount = source ? getQuestionsToAdd(form, source).length : 0;
    return source && questionCount > 0
      ? [{ ...phase, form: source, questionCount }]
      : [];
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
        <li key={`${source.processInstanceId}:${source.phaseId}`}>
          <Button
            variant="outline"
            className="h-auto w-full justify-start gap-3 p-3 text-start"
            onClick={() => onChoose(source)}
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
