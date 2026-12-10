'use client';

import { useMaybeUser } from '@/utils/UserProvider';
import { trpc } from '@op/api/client';
import { logger } from '@op/logging/client';
import { toast } from '@op/sense/Toast';
import { useMutation } from '@tanstack/react-query';
import { useCallback, useEffect, useRef } from 'react';

import { useRouter, useTranslations } from '@/lib/i18n';

import {
  hasProcessAnnouncementCookie,
  setProcessAnnouncementCookie,
} from '../ProcessAnnouncement/seenCookie';
import { CreateProcessWizard } from './CreateProcessWizard';
import { EMPTY_ANSWERS, type WizardState } from './flow';
import type { ProcessDraft } from './types';
import {
  clearWizardOrigin,
  clearWizardProgress,
  saveWizardProgress,
  takeWizardOrigin,
  useSavedWizardProgress,
} from './wizardProgress';

const PAST_INTRO: WizardState = { screen: 'type', answers: EMPTY_ANSWERS };

export function CreateProcessFlow({
  skipIntro = false,
}: {
  skipIntro?: boolean;
}) {
  const t = useTranslations();
  const tWizard = useTranslations('decisions.createWizard');
  const tPhaseKind = useTranslations('decisions.processAdmin');
  const router = useRouter();
  const utils = trpc.useUtils();
  const authUserId = useMaybeUser()?.authUserId;
  const savedProgress = useSavedWizardProgress();
  const progress = useRef<WizardState | null>(null);
  const isSubmitting = useRef(false);

  // Opening the wizard counts as meeting its announcement, so the account
  // records it. The cookie is set only once that succeeds: a visit that
  // failed to record tries again on the next one.
  useEffect(() => {
    if (!authUserId || hasProcessAnnouncementCookie(authUserId)) {
      return;
    }

    utils.client.notifications.markProcessAnnouncementSeen
      .mutate()
      .then(() => setProcessAnnouncementCookie(authUserId))
      .catch((error: unknown) => {
        logger.error('Wizard visit was not recorded on the account', {
          error,
        });
      });
  }, [utils, authUserId]);

  const createProcess = useMutation({
    mutationFn: (draft: ProcessDraft) =>
      utils.client.decision.createInstance.mutate({
        name: draft.name,
        type: draft.type,
        // A blank process starts with a Submissions and a Results phase, named
        // as their types, like a phase added from the process's add-a-phase menu.
        phases:
          draft.phases.length > 0
            ? draft.phases.map((phase) => ({
                kind: phase.kind,
                name: tWizard(phase.name),
              }))
            : [
                {
                  kind: 'submissions',
                  name: tPhaseKind('addPhaseKindCollect'),
                },
                { kind: 'results', name: tPhaseKind('addPhaseKindResults') },
              ],
      }),
    // Hook-level, so leaving the page mid-request still lands on the process.
    onSuccess: (decisionProfile) => {
      clearWizardOrigin();
      // Not push: Back must not reopen the wizard.
      router.replace(`/decisions/${decisionProfile.slug}`);
    },
    onError: (error) => {
      logger.error('Failed to create a decision process', { error });
    },
  });

  const saveProgress = useCallback((next: WizardState) => {
    // Not while a request is in flight: a save would undo the clear below.
    if (isSubmitting.current) {
      return;
    }

    progress.current = next;
    saveWizardProgress(next);
  }, []);

  const submit = (draft: ProcessDraft) => {
    // Cleared before the request, so a reload mid-flight cannot resubmit.
    isSubmitting.current = true;
    clearWizardProgress();

    // Per-call, so it runs only while this screen is still mounted.
    createProcess.mutate(draft, {
      onError: () => {
        isSubmitting.current = false;

        if (progress.current) {
          saveWizardProgress(progress.current);
        }

        toast.error(t('shell.createDecisionError'));
      },
    });
  };

  const exit = () => {
    clearWizardProgress();
    router.push(takeWizardOrigin() ?? '/');
  };

  if (savedProgress === undefined) {
    return <div className="h-dvh bg-muted" />;
  }

  return (
    <CreateProcessWizard
      // Saved progress wins: a reload keeps the screen it was on.
      initial={savedProgress ?? (skipIntro ? PAST_INTRO : null)}
      onProgressChange={saveProgress}
      onExit={exit}
      onComplete={submit}
      isSubmitting={createProcess.isPending || createProcess.isSuccess}
    />
  );
}
