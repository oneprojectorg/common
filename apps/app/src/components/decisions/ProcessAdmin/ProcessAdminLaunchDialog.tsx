'use client';

import { getDecisionCommonProperties } from '@op/analytics/client-utils';
import { trpc } from '@op/api/client';
import { ProcessStatus } from '@op/api/encoders';
import type { ProcessNoun } from '@op/common/client';
import { Button } from '@op/sense/Button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@op/sense/Dialog';
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldLabel,
} from '@op/sense/Field';
import { Header3 } from '@op/sense/Header';
import { NumberField } from '@op/sense/NumberField';
import { Separator } from '@op/sense/Separator';
import { Spinner } from '@op/sense/Spinner';
import {
  prefersReducedMotion,
  usePrefersReducedMotion,
} from '@op/sense/hooks/use-reduced-motion';
import { AnimatePresence, type Transition, motion } from 'motion/react';
import { PrefetchKind } from 'next/dist/client/components/router-reducer/router-reducer-types';
import { usePostHog } from 'posthog-js/react';
import {
  type ReactNode,
  type RefObject,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';

import { useRouter, useTranslations } from '@/lib/i18n';

import { ProcessAdminLaunchSuccess } from './ProcessAdminLaunchSuccess';
import { ProcessAdminVisibilityOptions } from './ProcessAdminVisibilityOptions';
import { useSaveInstance } from './useSaveInstance';

interface LaunchChoices {
  isPrivate: boolean;
  expectedParticipants: number | null;
  expectedProposals: number | null;
}

interface ProcessAdminLaunchDialogProps {
  slug: string;
  instanceId: string;
  isPrivate: boolean;
  expectedParticipants: number | null;
  expectedProposals: number | null;
  noun: ProcessNoun;
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
}

const COMMIT_HOLD_MS = 700;
const PAGE_FLIP_DELAY_MS = 240;
const FADE_IN: Transition = { duration: 0.2, ease: 'easeOut' };
const FADE_OUT: Transition = { duration: 0.15, ease: 'easeIn' };

export function ProcessAdminLaunchDialog({
  slug,
  instanceId,
  isPrivate,
  expectedParticipants,
  expectedProposals,
  noun,
  isOpen,
  onOpenChange,
}: ProcessAdminLaunchDialogProps) {
  const posthog = usePostHog();
  const router = useRouter();
  const utils = trpc.useUtils();
  const t = useTranslations('decisions.processAdmin');
  // Publishing replaces the draft's slug: this page stays up behind the dialog, but its URL is gone.
  const [live, setLive] = useState<{
    slug: string;
    isPrivate: boolean;
    expectedParticipants: number | null;
    expectedProposals: number | null;
  } | null>(null);
  // The launching state holds for a moment even when the save is quick, so the change reads.
  const [isHoldOver, setIsHoldOver] = useState(false);
  const [hasLeft, setHasLeft] = useState(false);
  const launchButtonRef = useRef<HTMLButtonElement>(null);
  const holdTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const leaveTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(
    () => () => {
      clearTimeout(holdTimer.current);
      clearTimeout(leaveTimer.current);
    },
    [],
  );
  const saveInstance = useSaveInstance(slug, {
    onSaved: (saved) => {
      if (!saved.didPublish) {
        return;
      }
      posthog.capture(
        'process_launch_confirmed',
        getDecisionCommonProperties({ decisionInstanceId: instanceId }),
      );
      const config = saved.processInstance.instanceData.config;
      setLive({
        slug: saved.slug,
        isPrivate: Boolean(config?.isPrivate),
        expectedParticipants: config?.expectedParticipants ?? null,
        expectedProposals: config?.expectedProposals ?? null,
      });
      void utils.decision.listDecisionProfiles.invalidate();
      // The whole page, not only its loading skeleton, so the live page swaps in without one.
      router.prefetch(`/decisions/${saved.slug}`, { kind: PrefetchKind.FULL });
    },
  });
  const isLive = live !== null && isHoldOver;
  const isCommitting = saveInstance.isPending || (live !== null && !isHoldOver);

  const launch = (choices: LaunchChoices) => {
    setIsHoldOver(false);
    clearTimeout(holdTimer.current);
    holdTimer.current = setTimeout(
      () => setIsHoldOver(true),
      prefersReducedMotion() ? 0 : COMMIT_HOLD_MS,
    );
    saveInstance.mutate(
      {
        instanceId,
        status: ProcessStatus.PUBLISHED,
        config: choices,
      },
      // The form comes back once it re-renders; the button held focus before the launch.
      {
        onError: () =>
          requestAnimationFrame(() => launchButtonRef.current?.focus()),
      },
    );
  };

  const goLive = (target: string) => {
    if (hasLeft) {
      return;
    }
    setHasLeft(true);
    leaveTimer.current = setTimeout(
      () => router.replace(`/decisions/${target}`),
      PAGE_FLIP_DELAY_MS,
    );
  };

  return (
    <Dialog
      open={(isOpen || live !== null) && !hasLeft}
      onOpenChange={(open) => {
        if (open || isCommitting) {
          return;
        }
        if (live !== null) {
          goLive(live.slug);
          return;
        }
        onOpenChange(false);
      }}
    >
      <DialogContent
        data-busy={isCommitting || undefined}
        showCloseButton={!isLive}
        className="launch-dialog sm:max-w-136"
      >
        <HeightMorph>
          <AnimatePresence initial={false} mode="popLayout">
            {live !== null && isLive ? (
              <motion.div
                key="live"
                className="flex flex-col"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={FADE_IN}
              >
                <ProcessAdminLaunchSuccess
                  slug={live.slug}
                  isPrivate={live.isPrivate}
                  expectedParticipants={live.expectedParticipants}
                  expectedProposals={live.expectedProposals}
                  noun={noun}
                  onGoLive={() => goLive(live.slug)}
                />
              </motion.div>
            ) : (
              <motion.div
                key="form"
                aria-busy={isCommitting || undefined}
                className="relative flex min-h-0 flex-1 flex-col"
                exit={{ opacity: 0 }}
                transition={FADE_OUT}
              >
                {/* A save that outlasts the hold shows that it is still going, rather than an empty dialog. */}
                <AnimatePresence>
                  {isCommitting && isHoldOver ? (
                    <motion.div
                      key="pending"
                      className="absolute inset-0 flex items-center justify-center gap-2 text-muted-foreground"
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1, transition: FADE_IN }}
                      exit={{ opacity: 0, transition: FADE_OUT }}
                    >
                      <Spinner aria-hidden role={undefined} />
                      <span role="status">{t('launchPending')}</span>
                    </motion.div>
                  ) : null}
                </AnimatePresence>
                <div
                  data-committing={isCommitting || undefined}
                  className="launch-form flex min-h-0 flex-1 flex-col"
                >
                  <LaunchForm
                    initialChoices={{
                      isPrivate,
                      expectedParticipants,
                      expectedProposals,
                    }}
                    isPending={isCommitting}
                    launchButtonRef={launchButtonRef}
                    onLaunch={launch}
                    onCancel={() => onOpenChange(false)}
                  />
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </HeightMorph>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Eases the card between the heights of its steps. Motion animates the measured pixels, since a CSS
 * transition cannot run to or from `auto`; below sm the dialog is a full-screen sheet and keeps `auto`.
 */
function HeightMorph({ children }: { children: ReactNode }) {
  const innerRef = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState<number>();
  const isReducedMotion = usePrefersReducedMotion();

  useLayoutEffect(() => {
    const inner = innerRef.current;
    if (!inner) {
      return;
    }
    const measure = () => setHeight(inner.offsetHeight);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(inner);
    return () => observer.disconnect();
  }, []);

  return (
    <motion.div
      initial={false}
      animate={height === undefined ? undefined : { height }}
      transition={
        isReducedMotion
          ? { duration: 0 }
          : { duration: 0.42, ease: [0.22, 0.9, 0.3, 1] }
      }
      className="flex min-h-0 flex-1 flex-col max-sm:h-auto! sm:flex-none sm:overflow-hidden"
    >
      <div
        ref={innerRef}
        className="relative flex min-h-0 flex-1 flex-col sm:flex-none"
      >
        {children}
      </div>
    </motion.div>
  );
}

/** Mounted only while the dialog is open, so each opening starts from the saved choices. */
function LaunchForm({
  initialChoices,
  isPending,
  launchButtonRef,
  onLaunch,
  onCancel,
}: {
  initialChoices: LaunchChoices;
  isPending: boolean;
  launchButtonRef: RefObject<HTMLButtonElement | null>;
  onLaunch: (choices: LaunchChoices) => void;
  onCancel: () => void;
}) {
  const t = useTranslations('decisions.processAdmin');
  const tShared = useTranslations();
  const [choices, setChoices] = useState(initialChoices);
  const hasInvalidTarget =
    getTargetError(choices.expectedParticipants) !== null ||
    getTargetError(choices.expectedProposals) !== null;

  return (
    <>
      <DialogHeader>
        <DialogTitle>{t('launchAction')}</DialogTitle>
      </DialogHeader>
      <div className="relative flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto p-6">
        <section className="flex flex-col gap-4">
          <Header3 className="text-label">{t('targetSection')}</Header3>
          <TargetField
            label={t('expectedParticipants')}
            description={t('expectedParticipantsHint')}
            value={choices.expectedParticipants}
            disabled={isPending}
            onChange={(expectedParticipants) =>
              setChoices((current) => ({ ...current, expectedParticipants }))
            }
          />
          <TargetField
            label={t('expectedProposals')}
            description={t('expectedProposalsHint')}
            value={choices.expectedProposals}
            disabled={isPending}
            onChange={(expectedProposals) =>
              setChoices((current) => ({ ...current, expectedProposals }))
            }
          />
        </section>
        <Separator />
        <section className="flex flex-col gap-4">
          <Header3 className="text-label">{t('visibilitySection')}</Header3>
          <ProcessAdminVisibilityOptions
            layout="columns"
            isPrivate={choices.isPrivate}
            onChange={(isPrivate) =>
              setChoices((current) => ({ ...current, isPrivate }))
            }
            disabled={isPending}
          />
        </section>
      </div>
      <DialogFooter>
        <Button variant="outline" disabled={isPending} onClick={onCancel}>
          {tShared('Cancel')}
        </Button>
        <Button
          ref={launchButtonRef}
          loading={isPending}
          disabled={hasInvalidTarget}
          onClick={() => onLaunch(choices)}
        >
          {t('launchConfirmAction')}
        </Button>
      </DialogFooter>
    </>
  );
}

function TargetField({
  label,
  description,
  value,
  disabled,
  onChange,
}: {
  label: string;
  description: string;
  value: number | null;
  disabled: boolean;
  onChange: (value: number | null) => void;
}) {
  const t = useTranslations('decisions.processAdmin');
  const inputId = useId();
  const descriptionId = useId();
  const [isErrorShown, setIsErrorShown] = useState(false);
  const error = getTargetError(value);

  return (
    <Field orientation="horizontal" className="gap-6">
      <FieldContent>
        <FieldLabel htmlFor={inputId}>{label}</FieldLabel>
        <FieldDescription id={descriptionId}>{description}</FieldDescription>
      </FieldContent>
      <NumberField
        id={inputId}
        aria-describedby={descriptionId}
        value={value}
        disabled={disabled}
        errorMessage={
          isErrorShown && error
            ? t(error === 'negative' ? 'targetNegative' : 'targetNotWhole')
            : undefined
        }
        onChange={(next) => {
          if (!getTargetError(next)) {
            setIsErrorShown(false);
          }
          onChange(next);
        }}
        onBlur={() => setIsErrorShown(true)}
        className="w-28 shrink-0"
      />
    </Field>
  );
}

function getTargetError(value: number | null) {
  if (value === null) {
    return null;
  }
  if (value < 0) {
    return 'negative';
  }
  return Number.isSafeInteger(value) ? null : 'notWhole';
}
