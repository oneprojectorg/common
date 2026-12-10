'use client';

import { getDecisionCommonProperties } from '@op/analytics/client-utils';
import { trpc } from '@op/api/client';
import { ProcessStatus } from '@op/api/encoders';
import { type ProcessNoun, hasAboutText } from '@op/common/client';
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
import { prefersReducedMotion } from '@op/sense/hooks/use-reduced-motion';
import { AnimatePresence, type Transition, motion } from 'motion/react';
import { PrefetchKind } from 'next/dist/client/components/router-reducer/router-reducer-types';
import { usePostHog } from 'posthog-js/react';
import {
  type ReactNode,
  type RefObject,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';

import { useRouter, useTranslations } from '@/lib/i18n';

import { getHttpStatus } from '../DevelopProposals/getHttpStatus';
import { ProcessAdminLaunchSuccess } from './ProcessAdminLaunchSuccess';
import { ProcessAdminVisibilityOptions } from './ProcessAdminVisibilityOptions';
import { LaunchHandoffContext } from './useLaunchPlay';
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
/** Longer than the 420ms step ease; ends it when no transition runs, as under reduced motion. */
const STEP_EASE_LIMIT_MS = 600;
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
  const handoff = useContext(LaunchHandoffContext);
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
  useEffect(() => () => clearTimeout(holdTimer.current), []);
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
      handoff?.onLaunched(saved.slug);
    },
    // The server refuses a launch with no About text, as the Launch button does.
    getErrorMessage: (error) => {
      const saved = utils.decision.getDecisionBySlug.getData({ slug });
      const isMissingAbout =
        getHttpStatus(error) === 400 &&
        saved !== undefined &&
        !hasAboutText({
          body: saved.processInstance.instanceData.overview?.body,
          description: saved.processInstance.description,
        });
      return isMissingAbout
        ? t('launchBlockedNoDescription', { section: t('aboutHeading') })
        : undefined;
    },
  });
  const isLive = live !== null && isHoldOver;
  const isCommitting = saveInstance.isPending || (live !== null && !isHoldOver);
  const [height, setHeight] = useState<number>();
  // Set before the success step's height is measured, so only the step change eases.
  const [isEasing, setIsEasing] = useState(false);
  useLayoutEffect(() => {
    if (!isLive) {
      return;
    }
    setIsEasing(true);
    const timer = setTimeout(() => setIsEasing(false), STEP_EASE_LIMIT_MS);
    return () => clearTimeout(timer);
  }, [isLive]);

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
        onError: (error) => {
          requestAnimationFrame(() => launchButtonRef.current?.focus());
          // Another tab may have changed what blocks a launch; reload so the Launch button shows why.
          if (getHttpStatus(error) === 400) {
            void utils.decision.getDecisionBySlug.invalidate({ slug });
          }
        },
      },
    );
  };

  const goLive = (target: string) => {
    if (hasLeft) {
      return;
    }
    setHasLeft(true);
    handoff?.onGoLive(target);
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
        data-easing={isEasing || undefined}
        style={height === undefined ? undefined : { height }}
        onTransitionEnd={(event) => {
          if (
            event.target === event.currentTarget &&
            event.propertyName === 'height'
          ) {
            setIsEasing(false);
          }
        }}
        showCloseButton={!isLive}
        className="launch-dialog launch-morph max-sm:h-auto! sm:max-w-136"
      >
        {/* Mounted with the dialog, so screen readers announce the text when it arrives. */}
        <span role="status" className="sr-only">
          {isCommitting && isHoldOver ? t('launchPending') : ''}
        </span>
        <StepBody onHeight={setHeight}>
          <AnimatePresence>
            {isCommitting && isHoldOver ? (
              <motion.div
                key="pending"
                className="pointer-events-none absolute inset-0 flex items-center justify-center gap-2 text-muted-foreground"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1, transition: FADE_IN }}
                exit={{ opacity: 0, transition: FADE_OUT }}
              >
                <Spinner aria-hidden role={undefined} />
                <span aria-hidden>{t('launchPending')}</span>
              </motion.div>
            ) : null}
          </AnimatePresence>
          {/* No exit for the form: it is already invisible, and its title would hold the dialog's name. */}
          {live !== null && isLive ? (
            <motion.div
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
            <div
              aria-busy={isCommitting || undefined}
              className="relative flex min-h-0 flex-1 flex-col"
            >
              <div
                data-committing={isCommitting || undefined}
                className="launch-form flex min-h-0 flex-1 flex-col"
              >
                <LaunchForm
                  noun={noun}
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
            </div>
          )}
        </StepBody>
      </DialogContent>
    </Dialog>
  );
}

/** The measured content: the popup takes its height plus the popup's own border. */
function StepBody({
  onHeight,
  children,
}: {
  onHeight: (height: number) => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const body = ref.current;
    const popup = body?.parentElement;
    if (!body || !popup) {
      return;
    }
    const measure = () =>
      onHeight(body.offsetHeight + popup.offsetHeight - popup.clientHeight);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(body);
    return () => observer.disconnect();
  }, [onHeight]);

  return (
    <div
      ref={ref}
      className="relative flex flex-col max-sm:min-h-0 max-sm:flex-1 sm:flex-none"
    >
      {children}
    </div>
  );
}

/** Mounted only while the dialog is open, so each opening starts from the saved choices. */
function LaunchForm({
  noun,
  initialChoices,
  isPending,
  launchButtonRef,
  onLaunch,
  onCancel,
}: {
  noun: ProcessNoun;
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
            label={t('expectedProposals', { noun })}
            description={t('expectedProposalsHint', { noun })}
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
