'use client';

import { useFeatureFlag } from '@/hooks/useFeatureFlag';
import { APIErrorBoundary } from '@/utils/APIErrorBoundary';
import { isolateBidi } from '@/utils/isolateBidi';
import { getDecisionCommonProperties } from '@op/analytics/client-utils';
import { trpc } from '@op/api/client';
import type { DecisionPhase } from '@op/api/encoders';
import {
  type ProcessNoun,
  getInstanceProcessNoun,
  hasOpenReviews,
} from '@op/common/client';
import { APP_NAME } from '@op/core';
import { Alert, AlertDescription, AlertTitle } from '@op/sense/Alert';
import { BadgeNumber } from '@op/sense/Badge';
import { Button } from '@op/sense/Button';
import { EditableText } from '@op/sense/EditableText';
import { Empty, EmptyHeader, EmptyTitle } from '@op/sense/Empty';
import { Skeleton } from '@op/sense/Skeleton';
import { StatusBadge } from '@op/sense/StatusBadge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@op/sense/Tabs';
import { toast } from '@op/sense/Toast';
import { cn } from '@op/sense/lib/utils';
import { useLinkStatus } from 'next/link';
import { usePostHog } from 'posthog-js/react';
import {
  Suspense,
  type ReactNode,
  type Ref,
  useEffect,
  useRef,
  useState,
  useTransition,
} from 'react';
import { LuArrowLeft, LuLock } from 'react-icons/lu';

import { useRouter, useTranslations } from '@/lib/i18n';

import { ButtonLink } from '@/components/ButtonLink';
import { CharacterCounter } from '@/components/collaboration/CharacterCounter';

import {
  PHASE_NAME_COUNTER_FROM,
  PHASE_NAME_INPUT_MAX_LENGTH,
} from '../processName';
import {
  type CategorySettings,
  countFieldsWithErrors,
  hasBudgetField,
} from '../proposalFormSchema';
import { countCriteriaWithErrors } from '../reviewFormSchema';
import { focusFirstFieldError } from './AdminFieldErrors';
import { ConfirmPhaseFormChangeDialog } from './ConfirmPhaseFormChangeDialog';
import { DiscardPhaseChangesDialog } from './DiscardPhaseChangesDialog';
import { PhaseDatesMissingDialog } from './PhaseDatesMissingDialog';
import { PhaseDeleteSection } from './PhaseDeleteSection';
import { PhaseOptionsCard, type ReviewsConfig } from './PhaseOptionsCard';
import { PhasePeopleCard } from './PhasePeopleCard';
import { PhaseReviewersCard } from './PhaseReviewersCard';
import { PhaseSetupBody } from './PhaseSetupBody';
import { ProcessAdminLoadError } from './ProcessAdminLoadError';
import { PhaseWindowCard } from './ProcessAdminPhaseSettings';
import { ReviewAllocationCard } from './ReviewAllocationCard';
import {
  type PhaseDeleteBlock,
  getAdminPhaseKind,
  getPhaseDeleteBlock,
  isPastPhase,
} from './adminPhaseKind';
import { isPhaseFormInUse } from './isPhaseFormInUse';
import { getProcessAdminStatus } from './processAdminStatus';
import { getReviewAllocationMode } from './reviewAllocationMode';
import { useAdminScrollKeep } from './useAdminScrollKeep';
import { usePhaseDraft } from './usePhaseDraft';
import { usePhaseInviteSend, usePhaseInviteeCount } from './usePhaseInvitees';
import { useProcessAdminDecision } from './useProcessAdminDecision';
import { getVotingSetupErrors, isChargedFromBudgetField } from './votingMethod';

type BlockedSave = {
  fieldCount: number;
  /** The voting phase that spends from the dropped Budget field. */
  budgetFieldPhase: string | undefined;
};

const BLOCKED_SAVE_TOAST_ID = 'phase-save-blocked';

export function ProcessAdminPhasePage({
  slug,
  phaseSlug,
}: {
  slug: string;
  phaseSlug: string;
}) {
  return (
    <APIErrorBoundary
      fallbacks={{
        default: () => (
          <PhasePageFrame slug={slug}>
            <ProcessAdminLoadError subject="phase" />
          </PhasePageFrame>
        ),
      }}
    >
      <Suspense fallback={<ProcessAdminPhasePageSkeleton />}>
        <ProcessAdminPhasePageSuspense slug={slug} phaseSlug={phaseSlug} />
      </Suspense>
    </APIErrorBoundary>
  );
}

export function ProcessAdminPhasePageSkeleton() {
  return (
    <PhasePageFrame>
      <PhaseTitle>
        <Skeleton className="h-6 w-28" />
        <Skeleton className="h-10 w-64" />
      </PhaseTitle>
      <div className="flex flex-col gap-6">
        <Skeleton className="h-12 w-64" />
        <PhaseColumns>
          <Skeleton className="h-96 min-w-0 flex-1 rounded-lg" />
          <PhaseSettingsColumn>
            <Skeleton className="h-40 rounded-lg" />
          </PhaseSettingsColumn>
        </PhaseColumns>
      </div>
    </PhasePageFrame>
  );
}

function ProcessAdminPhasePageSuspense({
  slug,
  phaseSlug,
}: {
  slug: string;
  phaseSlug: string;
}) {
  const t = useTranslations('decisions.processAdmin');
  const [decisionProfile] = useProcessAdminDecision(slug);
  const {
    id: processInstanceId,
    phases,
    status,
    currentStateId,
    instanceData,
  } = decisionProfile.processInstance;
  const index = phases.findIndex((candidate) => candidate.slug === phaseSlug);
  const phase = phases[index];
  const adminStatus = getProcessAdminStatus(status);
  const isDraft = adminStatus === 'draft';

  const phaseName = phase?.name ?? '';
  const decisionName = decisionProfile.name;

  useEffect(() => {
    const title = t('phasePageTitle', {
      phaseName: isolateBidi(phaseName),
      decisionName: isolateBidi(decisionName),
    });
    document.title = `${title} | ${APP_NAME}`;
  }, [t, phaseName, decisionName]);

  return (
    <>
      <p role="status" className="sr-only">
        {phase ? null : t('phaseNotFound')}
      </p>
      {phase ? (
        <PhaseEditor
          key={phase.id ?? phase.phaseId}
          slug={slug}
          processName={decisionName}
          phase={phase}
          noun={getInstanceProcessNoun(
            {
              templateId: instanceData.templateId,
              phases,
              developPlaceholder: instanceData.developPlaceholder,
            },
            phase.phaseId,
          )}
          earlierPhases={phases.slice(0, index)}
          otherPhases={phases.filter((_, position) => position !== index)}
          budgetVotingPhase={phases
            .slice(index + 1)
            .find(({ rules }) => isChargedFromBudgetField(rules ?? {}))}
          processInstanceId={processInstanceId}
          decisionProfileId={decisionProfile.id}
          reviewsConfig={instanceData.config}
          instanceFormSchema={instanceData.proposalTemplate}
          categorySettings={{
            labels: (instanceData.config?.categories ?? []).map(
              (category) => category.label,
            ),
          }}
          isDraft={isDraft}
          isCurrentPhase={
            adminStatus === 'live' && phase.phaseId === currentStateId
          }
          isLocked={isPastPhase({
            status: adminStatus,
            currentStateId,
            phases,
            index,
          })}
          isFormInUse={isPhaseFormInUse({
            isDraft,
            isCurrentState: phase.phaseId === currentStateId,
          })}
          deleteBlock={getPhaseDeleteBlock({
            status: adminStatus,
            phases,
            index,
            currentStateId,
          })}
        />
      ) : (
        <PhasePageFrame slug={slug} processName={decisionName}>
          <Empty className="border-0" aria-hidden>
            <EmptyHeader>
              <EmptyTitle>{t('phaseNotFound')}</EmptyTitle>
            </EmptyHeader>
          </Empty>
        </PhasePageFrame>
      )}
    </>
  );
}

function PhaseEditor({
  slug,
  processName,
  phase,
  noun,
  earlierPhases,
  otherPhases,
  budgetVotingPhase,
  processInstanceId,
  decisionProfileId,
  reviewsConfig,
  instanceFormSchema,
  categorySettings,
  isDraft,
  isCurrentPhase,
  isLocked,
  isFormInUse,
  deleteBlock,
}: {
  slug: string;
  processName: string;
  phase: DecisionPhase;
  noun: ProcessNoun;
  earlierPhases: DecisionPhase[];
  otherPhases: DecisionPhase[];
  budgetVotingPhase: DecisionPhase | undefined;
  processInstanceId: string;
  decisionProfileId: string;
  reviewsConfig: ReviewsConfig;
  instanceFormSchema: Record<string, unknown> | undefined;
  categorySettings: CategorySettings;
  isDraft: boolean;
  isCurrentPhase: boolean;
  isLocked: boolean;
  isFormInUse: boolean;
  deleteBlock: PhaseDeleteBlock | null;
}) {
  const t = useTranslations('decisions.processAdmin');
  const tShared = useTranslations();
  const scrollRef = useRef<HTMLDivElement>(null);
  useAdminScrollKeep(scrollRef);
  const kind = getAdminPhaseKind(phase);
  const canEdit = !isLocked && phase.id !== null;
  const draft = usePhaseDraft({
    slug,
    processInstanceId,
    phase,
    canEdit,
    isVotingUnderWay: kind === 'Vote' && isCurrentPhase,
  });
  // Blocks saving a window that has no end day.
  const isWindowIncomplete =
    draft.dirtyFields.includes('window') &&
    Boolean(draft.values.window.startDate) &&
    !draft.values.window.endDate;
  const [isEndDateRequested, setIsEndDateRequested] = useState(false);
  if (isEndDateRequested && !isWindowIncomplete) {
    setIsEndDateRequested(false);
  }
  const [tab, setTab] = useState('setup');
  const isResultsDisplayEnabled = useFeatureFlag('results-display');
  const hasSetupTab = kind !== 'Results' || isResultsDisplayEnabled;
  const activeTab = hasSetupTab ? tab : 'people';
  const setupRef = useRef<HTMLDivElement>(null);
  const [saveAttempt, setSaveAttempt] = useState(0);
  const [blockedSave, setBlockedSave] = useState<BlockedSave | null>(null);
  const budgetVotingPhaseName =
    budgetVotingPhase &&
    (budgetVotingPhase.name ||
      tShared('decisions.processBuilder.untitledPhase'));
  const budgetDeleteBlock =
    budgetVotingPhaseName === undefined
      ? undefined
      : {
          title: t('budgetFieldInUseTitle'),
          description: t.rich('budgetFieldInUse', {
            phase: budgetVotingPhaseName,
            strong: boldPhaseName,
          }),
        };
  const isBudgetFieldMissing =
    budgetVotingPhaseName !== undefined &&
    hasBudgetField(draft.savedForm) &&
    !hasBudgetField(draft.values.form);
  // In a draft nothing is sent before the launch. A phase opened after people
  // were added still sends: open access covers only members of the decision.
  const invites = usePhaseInviteSend({
    phaseId: phase.id,
    enabled: canEdit && !isDraft,
  });
  const hasUnsentInvites = (invites.unsentCount ?? 0) > 0;
  // A change of the list asks for a save at once, before the count of waiting invites is read again.
  const isListChanged = canEdit && invites.isListChanged;
  const hasListChanges = hasUnsentInvites || isListChanged;
  useEffect(() => {
    if (!blockedSave) {
      return;
    }
    const budgetFieldMissing =
      blockedSave.budgetFieldPhase === undefined
        ? undefined
        : t.rich('phaseBudgetFieldMissing', {
            phase: blockedSave.budgetFieldPhase,
            strong: boldPhaseName,
          });
    // Focus first, so the toast's polite announcement follows the focused control instead of being cut off by it.
    if (blockedSave.fieldCount > 0) {
      focusFirstFieldError(setupRef.current);
      toast.error(
        t('phaseFieldsNeedAttention', { count: blockedSave.fieldCount }),
        { id: BLOCKED_SAVE_TOAST_ID, description: budgetFieldMissing },
      );
    } else {
      setupRef.current
        ?.querySelector<HTMLElement>('[data-slot="admin-add-field"]')
        ?.focus();
      toast.error(budgetFieldMissing, { id: BLOCKED_SAVE_TOAST_ID });
    }
    setBlockedSave(null);
  }, [blockedSave, t]);
  const posthog = usePostHog();
  const router = useRouter();
  const [isLeavingAfterSave, startLeavingAfterSave] = useTransition();
  const [isAskingForDates, setIsAskingForDates] = useState(false);
  const [isDatePickerOpen, setIsDatePickerOpen] = useState(false);
  // Dates picked after "Add dates" save straight away: the rest of the phase was saved already.
  const [isAddingDates, setIsAddingDates] = useState(false);
  const [isSavingPickedDates, setIsSavingPickedDates] = useState(false);
  const leaveAfterSave = () =>
    startLeavingAfterSave(() => router.push(getOverviewHref(slug)));
  const isOpenRef = useRef(false);
  useEffect(() => {
    isOpenRef.current = true;
    return () => {
      isOpenRef.current = false;
    };
  }, []);
  const save = () => {
    if (isBudgetFieldMissing || isWindowIncomplete) {
      return;
    }
    if (!draft.isDirty) {
      invites.send();
      return;
    }
    const openReviews = hasOpenReviews({ rules: draft.values.rules });
    const isOpenReviewsChange =
      openReviews !== hasOpenReviews({ rules: draft.savedRules });
    const savedFrom = window.location.pathname;
    const isMissingDates =
      !draft.values.window.startDate || !draft.values.window.endDate;
    draft.save({
      // A failed save sends no invite.
      onSaved: () => {
        toast.dismiss(BLOCKED_SAVE_TOAST_ID);
        // A count not read yet may hide people who wait.
        if (invites.unsentCount !== 0 || isListChanged) {
          invites.send();
        }
        if (isOpenReviewsChange) {
          posthog.capture(
            'open_reviews_toggled',
            getDecisionCommonProperties({
              decisionInstanceId: processInstanceId,
              additionalProps: {
                phase_id: phase.phaseId,
                enabled: openReviews,
              },
            }),
          );
        }
        // Browser Back changes the URL before the editor unmounts.
        if (isOpenRef.current && window.location.pathname === savedFrom) {
          if (isMissingDates) {
            setIsAskingForDates(true);
          } else {
            leaveAfterSave();
          }
        }
      },
    });
  };
  const updateButtonRef = useRef<HTMLButtonElement>(null);
  const [isConfirmingForm, setIsConfirmingForm] = useState(false);
  const isReviewing = isFormInUse && kind === 'Review';
  const submittedReviews = trpc.decision.listPhaseReviewAssignments.useQuery(
    { processInstanceId, phaseId: phase.phaseId },
    {
      enabled: isReviewing,
      select: (assignments) =>
        assignments.reviewers.some((reviewer) => reviewer.submittedCount > 0),
    },
  );
  // Unless a settled count says none, ask: a submitted review must not change form unnoticed.
  const isRubricInUse =
    isReviewing &&
    (submittedReviews.data !== false ||
      submittedReviews.isFetching ||
      submittedReviews.isError);
  const isRubricChanged = isReviewing && draft.dirtyFields.includes('rubric');
  const formChanges = {
    proposalForm: isFormInUse && draft.dirtyFields.includes('form'),
    reviewForm: isRubricChanged && (isRubricInUse || isConfirmingForm),
  };
  const needsFormConfirm = formChanges.proposalForm || formChanges.reviewForm;
  // A refresh can lock the phase or land the change while the dialog is open; a count that settles on none keeps it open.
  if (
    isConfirmingForm &&
    ((!formChanges.proposalForm && !isRubricChanged) || isBudgetFieldMissing)
  ) {
    setIsConfirmingForm(false);
  }
  const requestSave = () => {
    if (isWindowIncomplete) {
      setIsEndDateRequested(true);
    }
    const fieldsNeedingAttention =
      (draft.dirtyFields.includes('form') && draft.values.form !== undefined
        ? countFieldsWithErrors(draft.values.form)
        : 0) +
      (draft.isRubricDirty ? countCriteriaWithErrors(draft.values.rubric) : 0) +
      (kind === 'Vote'
        ? Object.keys(getVotingSetupErrors(draft.values.rules)).length
        : 0);
    const budgetFieldPhase = isBudgetFieldMissing
      ? budgetVotingPhaseName
      : undefined;
    if (fieldsNeedingAttention > 0 || budgetFieldPhase !== undefined) {
      setTab('setup');
      if (fieldsNeedingAttention > 0) {
        setSaveAttempt((attempt) => attempt + 1);
      }
      setBlockedSave({ fieldCount: fieldsNeedingAttention, budgetFieldPhase });
    } else if (isWindowIncomplete) {
      return;
    } else if (needsFormConfirm) {
      setIsConfirmingForm(true);
    } else {
      save();
    }
  };
  // save() sends the draft of the render it belongs to, so it runs once the picked dates are in it.
  useEffect(() => {
    if (isSavingPickedDates) {
      setIsSavingPickedDates(false);
      requestSave();
    }
  }, [isSavingPickedDates, requestSave]);
  const isManualReview =
    kind === 'Review' &&
    isCurrentPhase &&
    getReviewAllocationMode(draft.savedRules, reviewsConfig) === 'manual';
  let saveState: ReactNode = null;
  if (draft.isSaving || isLeavingAfterSave) {
    saveState = t('phaseSaving');
  } else if (draft.isDirty) {
    saveState = t('phaseUnsavedChanges');
  } else if (invites.isSending) {
    saveState = t('phaseInvitesSending');
  } else if (hasUnsentInvites) {
    saveState = t('phaseInvitesUnsent', { count: invites.unsentCount ?? 0 });
  } else if (isListChanged) {
    saveState = t('phaseUnsavedChanges');
  }

  return (
    <PhasePageFrame
      slug={slug}
      processName={processName}
      scrollRef={scrollRef}
      hasUnsavedChanges={draft.hasUnsentChanges}
      hasUnsavedListChange={isListChanged}
      onDiscard={() => {
        draft.discard();
        invites.forgetListChange();
      }}
      isSaving={draft.isSaving || isLeavingAfterSave}
      action={
        <div className="flex items-center gap-3">
          <p
            aria-live="polite"
            className="sr-only text-sm text-muted-foreground sm:not-sr-only"
          >
            {saveState}
          </p>
          <Button
            ref={updateButtonRef}
            disabled={!draft.isDirty && !hasListChanges}
            focusableWhenDisabled
            className="aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
            loading={draft.isSaving || invites.isSending || isLeavingAfterSave}
            onClick={requestSave}
          >
            {isDraft ? tShared('Save') : tShared('Update')}
          </Button>
          <ConfirmPhaseFormChangeDialog
            open={isConfirmingForm}
            changes={formChanges}
            onOpenChange={setIsConfirmingForm}
            onConfirm={save}
            returnFocusRef={updateButtonRef}
          />
          <PhaseDatesMissingDialog
            open={isAskingForDates}
            onFinishLater={() => {
              setIsAskingForDates(false);
              leaveAfterSave();
            }}
            onAddDates={() => {
              setIsAskingForDates(false);
              setIsAddingDates(true);
              setIsDatePickerOpen(true);
            }}
          />
        </div>
      }
    >
      <PhaseTitle>
        <StatusBadge variant="inactive" icon={false}>
          {t(`phaseBadge${kind}`)}
        </StatusBadge>
        <EditableText
          as="h1"
          wrap
          value={draft.values.name}
          label={t('phaseNameLabel')}
          editHint={t('editTitleHint')}
          doneLabel={tShared('Done')}
          saveHint={t('saveTitleHint')}
          maxLength={PHASE_NAME_INPUT_MAX_LENGTH}
          renderCounter={({ id, count }) =>
            count >= PHASE_NAME_COUNTER_FROM ? (
              <CharacterCounter
                id={id}
                count={count}
                max={PHASE_NAME_INPUT_MAX_LENGTH}
              />
            ) : null
          }
          disabled={!canEdit}
          iconClassName="size-5"
          className="font-serif text-display font-light"
          onCommit={draft.setName}
        />
        {isLocked ? (
          <Alert role="note" className="mt-2">
            <LuLock aria-hidden />
            <AlertTitle>{t('pastPhaseNoticeTitle')}</AlertTitle>
            <AlertDescription>
              {t('pastPhaseNoticeDescription')}
            </AlertDescription>
          </Alert>
        ) : null}
      </PhaseTitle>
      <Tabs
        value={activeTab}
        onValueChange={(value) => setTab(String(value))}
        className="flex flex-col gap-6"
      >
        <TabsList variant="line">
          {hasSetupTab ? (
            <TabsTrigger value="setup">
              {t(`phaseSetupTab${kind}`, { noun })}
            </TabsTrigger>
          ) : null}
          <TabsTrigger value="people">
            {t(`phasePeopleTab${kind}`)}
            {draft.values.inviteOnly && phase.id ? (
              // Its own boundary: the page does not wait for the count, and a failed read costs only the count.
              <APIErrorBoundary fallbacks={{ default: () => null }}>
                <Suspense fallback={null}>
                  <PhaseInviteeCountSuspense
                    phaseId={phase.id}
                    canEdit={canEdit}
                  />
                </Suspense>
              </APIErrorBoundary>
            ) : null}
          </TabsTrigger>
        </TabsList>
        <PhaseColumns>
          {hasSetupTab ? (
            <TabsContent
              ref={setupRef}
              value="setup"
              keepMounted
              className="min-w-0 flex-1"
            >
              <PhaseSetupBody
                processInstanceId={processInstanceId}
                decisionProfileId={decisionProfileId}
                kind={kind}
                noun={noun}
                budgetSource={{
                  processInstanceId,
                  phases: [...earlierPhases, phase],
                  instanceFormSchema,
                }}
                isCurrentPhase={isCurrentPhase}
                rules={draft.values.rules}
                savedRules={draft.savedRules}
                form={draft.values.form}
                budgetDeleteBlock={budgetDeleteBlock}
                categorySettings={categorySettings}
                disabled={!canEdit}
                saveAttempt={saveAttempt}
                onRulesChange={draft.editRules}
                onFormChange={draft.setForm}
                rubric={draft.values.rubric}
                savedRubric={draft.savedRubric}
                onRubricChange={draft.editRubric}
                reviewsConfig={reviewsConfig}
              />
            </TabsContent>
          ) : null}
          <TabsContent
            value="people"
            className="flex min-w-0 flex-1 flex-col gap-6"
          >
            {isManualReview ? (
              <PhaseReviewersCard
                processInstanceId={processInstanceId}
                phaseId={phase.phaseId}
                disabled={!canEdit}
              />
            ) : null}
            <PhasePeopleCard
              kind={kind}
              noun={noun}
              isDraft={isDraft}
              phase={phase}
              isInviteOnly={draft.values.inviteOnly}
              onInviteOnlyChange={draft.setInviteOnly}
              otherPhases={otherPhases}
              disabled={!canEdit}
            />
          </TabsContent>
          <PhaseSettingsColumn>
            <PhaseWindowCard
              kind={kind}
              value={draft.values.window}
              saved={{ startDate: phase.startDate, endDate: phase.endDate }}
              earlierPhases={earlierPhases}
              disabled={!canEdit}
              isEndDateMissing={isEndDateRequested}
              isPickerOpen={isDatePickerOpen}
              onPickerOpenChange={(open) => {
                setIsDatePickerOpen(open);
                if (!open) {
                  setIsAddingDates(false);
                }
              }}
              onChange={(window) => {
                draft.setWindow(window);
                if (isAddingDates) {
                  setIsSavingPickedDates(true);
                }
              }}
            />
            {kind === 'Review' ? (
              <ReviewAllocationCard
                noun={noun}
                processInstanceId={processInstanceId}
                phaseId={phase.phaseId}
                isCurrentPhase={isCurrentPhase}
                rules={draft.values.rules}
                savedRules={draft.savedRules}
                reviewsConfig={reviewsConfig}
                disabled={!canEdit}
                onChange={draft.editRules}
              />
            ) : null}
            <PhaseOptionsCard
              noun={noun}
              rules={draft.values.rules}
              savedRules={draft.savedRules}
              reviewsConfig={reviewsConfig}
              disabled={!canEdit}
              onChange={draft.editRules}
              isInviteOnly={draft.values.inviteOnly}
              onInviteOnlyChange={draft.setInviteOnly}
            />
          </PhaseSettingsColumn>
        </PhaseColumns>
      </Tabs>
      {phase.id ? (
        <PhaseDeleteSection
          slug={slug}
          phaseRowId={phase.id}
          phaseName={phase.name ?? ''}
          block={deleteBlock}
          disabled={draft.isSaving}
          onDeleted={draft.discard}
        />
      ) : null}
    </PhasePageFrame>
  );
}

function PhaseInviteeCountSuspense({
  phaseId,
  canEdit,
}: {
  /** The phase's row id. */
  phaseId: string;
  canEdit: boolean;
}) {
  const t = useTranslations('decisions.processAdmin');
  const count = usePhaseInviteeCount(phaseId).total;

  return (
    <>
      <BadgeNumber
        variant={count === 0 && canEdit ? 'destructive' : 'secondary'}
        className="ms-1"
        aria-hidden
      >
        {count}
      </BadgeNumber>
      <span className="sr-only">{t('phaseInviteeCount', { count })}</span>
    </>
  );
}

function PhasePageFrame({
  slug,
  processName,
  action,
  hasUnsavedChanges = false,
  hasUnsavedListChange = false,
  onDiscard,
  isSaving = false,
  scrollRef,
  children,
}: {
  /** Omitted while loading, when the route's params are not available yet. */
  slug?: string;
  processName?: string;
  action?: ReactNode;
  hasUnsavedChanges?: boolean;
  /**
   * The invite list changed since the last save. Back asks, but a reload does
   * not: the list is already written, and invites that wait show after it.
   */
  hasUnsavedListChange?: boolean;
  onDiscard?: () => void;
  /** Set from a save's start until the page it leads to opens. */
  isSaving?: boolean;
  scrollRef?: Ref<HTMLDivElement>;
  children: ReactNode;
}) {
  const tShared = useTranslations();
  const [isConfirmingLeave, setIsConfirmingLeave] = useState(false);
  const [isLeaving, setIsLeaving] = useState(false);
  const backHref = slug ? getOverviewHref(slug) : undefined;

  useEffect(() => {
    if (!hasUnsavedChanges) {
      return;
    }
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [hasUnsavedChanges]);

  return (
    <div className="flex h-dvh flex-col bg-muted">
      <header className="shrink-0 border-b bg-background">
        <div className="flex h-14 items-center justify-between gap-3 px-4 md:px-6">
          <div className="flex min-w-0 items-center gap-3">
            {backHref ? (
              <ButtonLink
                href={backHref}
                variant="link"
                onClick={(event) => {
                  const opensElsewhere =
                    event.button !== 0 ||
                    event.metaKey ||
                    event.ctrlKey ||
                    event.shiftKey ||
                    event.altKey;
                  if (
                    (hasUnsavedChanges || hasUnsavedListChange) &&
                    !opensElsewhere
                  ) {
                    event.preventDefault();
                    setIsConfirmingLeave(true);
                  }
                }}
              >
                <LuArrowLeft className="size-4 rtl:-scale-x-100" aria-hidden />
                {tShared('Back')}
                <LinkPendingReporter onPendingChange={setIsLeaving} />
              </ButtonLink>
            ) : (
              <Skeleton className="h-5 w-16" />
            )}
            {processName ? (
              <p
                dir="auto"
                className="min-w-0 truncate font-serif text-label ltr:text-left rtl:text-right"
              >
                {processName}
              </p>
            ) : null}
          </div>
          <div className="shrink-0" inert={isLeaving}>
            {action}
          </div>
        </div>
      </header>
      <div
        ref={scrollRef}
        className="min-h-0 flex-1 overflow-x-clip overflow-y-auto [scrollbar-gutter:stable]"
      >
        {/* Edits made after the leave check, or after Save, would be lost. */}
        <main
          inert={isLeaving || isSaving}
          className={cn(
            'mx-auto flex w-full max-w-272 flex-col gap-10 px-4 py-10 transition-opacity md:px-6',
            isSaving && 'opacity-50',
          )}
        >
          {children}
        </main>
      </div>
      {backHref ? (
        <DiscardPhaseChangesDialog
          open={isConfirmingLeave}
          onOpenChange={setIsConfirmingLeave}
          leaveHref={backHref}
          onDiscard={onDiscard}
        />
      ) : null}
    </div>
  );
}

function LinkPendingReporter({
  onPendingChange,
}: {
  onPendingChange: (pending: boolean) => void;
}) {
  const { pending } = useLinkStatus();
  useEffect(() => onPendingChange(pending), [pending, onPendingChange]);
  return null;
}

function getOverviewHref(slug: string) {
  return `/decisions/${slug}`;
}

function PhaseTitle({ children }: { children: ReactNode }) {
  return <div className="flex flex-col items-start gap-2">{children}</div>;
}

function PhaseColumns({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-col gap-6 md:flex-row md:items-start md:gap-10">
      {children}
    </div>
  );
}

function PhaseSettingsColumn({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-4 md:w-80 md:shrink-0">
      {children}
    </div>
  );
}

function boldPhaseName(chunks: ReactNode) {
  return (
    <strong>
      <bdi>{chunks}</bdi>
    </strong>
  );
}
