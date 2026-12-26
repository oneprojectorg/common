'use client';

import { Button } from '@op/sense/Button';
import { Progress } from '@op/sense/Progress';
import { toast } from '@op/sense/Toast';
import {
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useReducer,
  useRef,
  useState,
} from 'react';
import { LuArrowLeft, LuArrowRight } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import { STEP_HEADING_ID } from '@/components/decisions/CreateProcessWizard/StepHeading';

import type { NotBuiltYetAction } from '../notBuiltYet';
import { DetailsStep, NAME_INPUT_ID, WEBSITE_INPUT_ID } from './DetailsStep';
import type { ProjectSteward } from './ProjectStewardsField';
import { SourceStep } from './SourceStep';
import {
  type CreateProjectValues,
  type DetailsErrors,
  type ProjectSource,
  type ProposalPrefill,
  type WizardScreen,
  getAvailableStewardProfileIds,
  getCreateProjectValues,
  getDetailsErrors,
  getInitialState,
  getTotalSteps,
  isNameMissing,
  progressPercent,
  stepOf,
  wizardReducer,
} from './flow';

/** The "Which proposal?" step, whose pick lives outside the wizard. */
export interface ProposalStep {
  content: ReactNode;
  /** Whether a proposal is picked, so the step can continue. */
  isAnswered: boolean;
  onContinue: () => void;
  /** Drops the pick, when the person chooses to start from scratch. */
  onUnpick: () => void;
}

export function CreateProjectWizard({
  stewards,
  defaultStewardProfileId,
  prefill,
  title,
  detail,
  stewardDescription,
  stewardsHint,
  suggestedStewards,
  followersDescription,
  phasesGroup,
  onSubmit,
  onExit,
  onOpenDetails,
  onSourceSubmit,
  proposalStep,
  onBackToProposals,
  onNotBuilt,
  isSubmitting = false,
}: {
  /** The organizations the person may create a project in. */
  stewards: ProjectSteward[];
  defaultStewardProfileId: string;
  /** The details of the selected proposal the project is made from. Omit to start from scratch. */
  prefill?: ProposalPrefill;
  /** The top bar's title. Omit for "New project". */
  title?: string;
  /** The muted line under the top bar's title. Omit for none. */
  detail?: ReactNode;
  /** The line under each steward. Omit for "Steward. Your organization." */
  stewardDescription?: string;
  /** Help under the stewards. Omit for none. */
  stewardsHint?: string;
  /** Organizations the stewards field suggests. Omit for none. */
  suggestedStewards?: ProjectSteward[];
  /** The sentence on who will follow the project. Omit for none. */
  followersDescription?: string;
  /** The Phases group, last on the details screen. Omit for none. */
  phasesGroup?: ReactNode;
  onSubmit: (values: CreateProjectValues) => void;
  onExit: (screen: WizardScreen) => void;
  /** Called when the person opens the prefilled details to change them. */
  onOpenDetails?: () => void;
  /** Called when the person continues from the source step. */
  onSourceSubmit?: (source: ProjectSource) => void;
  /** The "Which proposal?" step. Omit when the wizard opens on a proposal. */
  proposalStep?: ProposalStep;
  /** Back from the details of a proposal picked in the wizard. Omit for none. */
  onBackToProposals?: () => void;
  /** Called by the parts of the flow that have no backend yet. */
  onNotBuilt: (action: NotBuiltYetAction) => void;
  isSubmitting?: boolean;
}) {
  const t = useTranslations('projects.createWizard');
  const tShared = useTranslations();
  // Read once: a pick made later on the "Which proposal?" step changes nothing here.
  const [hasPickedProposal] = useState(() =>
    Boolean(onBackToProposals ?? proposalStep?.isAnswered),
  );
  const [state, dispatch] = useReducer(
    wizardReducer,
    { stewardProfileId: defaultStewardProfileId, prefill, hasPickedProposal },
    getInitialState,
  );
  const { screen, source, areDetailsOpen } = state;
  // The organizations can change while the wizard is open. A choice that is
  // gone drops out, and with none left the default comes back.
  const details = {
    ...state.details,
    stewardProfileIds: getAvailableStewardProfileIds({
      stewards,
      stewardProfileIds: state.details.stewardProfileIds,
      defaultStewardProfileId,
    }),
  };
  const [errors, setErrors] = useState<DetailsErrors>({});
  const step = stepOf(state);
  const totalSteps = getTotalSteps(state);

  const submitButtonRef = useRef<HTMLButtonElement>(null);
  const wasSubmitting = useRef(isSubmitting);

  // A failed create ends the submit without leaving the page. The button was
  // disabled while it loaded, so focus went to the body; give it back.
  useEffect(() => {
    if (wasSubmitting.current && !isSubmitting) {
      submitButtonRef.current?.focus();
    }

    wasSubmitting.current = isSubmitting;
  }, [isSubmitting]);

  // The preview URL lives as long as the wizard; revoke the last one on leave.
  const coverPreviewUrl = useRef<string | undefined>(undefined);

  useEffect(() => {
    coverPreviewUrl.current = details.cover?.previewUrl;
  }, [details.cover]);

  useEffect(
    () => () => {
      if (coverPreviewUrl.current) {
        URL.revokeObjectURL(coverPreviewUrl.current);
      }
    },
    [],
  );

  // The details from scratch open on their first field; another step focuses
  // its heading so it is announced. On mount only when a picked proposal
  // moved the person between the wizard and the flow of that proposal.
  const hasStepped = useRef(false);

  useEffect(() => {
    if (!hasStepped.current) {
      hasStepped.current = true;

      if (!hasPickedProposal) {
        return;
      }
    }

    document
      .getElementById(
        screen === 'details' && areDetailsOpen
          ? NAME_INPUT_ID
          : STEP_HEADING_ID,
      )
      ?.focus();
  }, [screen, areDetailsOpen, hasPickedProposal]);

  // Escape leaves the wizard, unless a popup or a search with text takes it.
  // In the capture phase, so the check sees the control before it reacts.
  useEffect(() => {
    if (isSubmitting) {
      return;
    }

    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) {
        return;
      }

      if (isEscapeTakenByControl(event.target)) {
        return;
      }

      onExit(screen);
    };

    document.addEventListener('keydown', handleKeyDown, true);

    return () => document.removeEventListener('keydown', handleKeyDown, true);
  }, [isSubmitting, onExit, screen]);

  // "Edit details" swaps the closed card for the fields; the name field takes
  // the focus the button had. Not on mount.
  const wereDetailsOpen = useRef(areDetailsOpen);

  useEffect(() => {
    if (areDetailsOpen && !wereDetailsOpen.current) {
      document.getElementById(NAME_INPUT_ID)?.focus();
    }

    wereDetailsOpen.current = areDetailsOpen;
  }, [areDetailsOpen]);

  const openDetails = () => {
    if (areDetailsOpen) {
      return;
    }

    dispatch({ type: 'openDetails' });
    onOpenDetails?.();
  };

  const isNameEmpty = isNameMissing(details);

  const askForName = () => {
    toast.error(t('nameRequiredError'));

    if (areDetailsOpen) {
      document.getElementById(NAME_INPUT_ID)?.focus();
    } else {
      openDetails();
    }
  };

  const submitSource = () => {
    if (!source) {
      toast.error(t('sourceRequiredError'));
      return;
    }

    onSourceSubmit?.(source);
    dispatch({ type: 'next' });
  };

  const submitProposal = () => {
    if (!proposalStep?.isAnswered) {
      toast.error(t('proposalRequiredError'));
      return;
    }

    proposalStep.onContinue();
  };

  const submitDetails = () => {
    if (isSubmitting) {
      return;
    }

    if (isNameEmpty) {
      askForName();
      return;
    }

    const nextErrors = getDetailsErrors(details);
    setErrors(nextErrors);

    if (nextErrors.website) {
      document.getElementById(WEBSITE_INPUT_ID)?.focus();
      return;
    }

    onSubmit(getCreateProjectValues(details));
  };

  let body;
  if (screen === 'source') {
    body = (
      <SourceStep
        source={source}
        onSourceChange={(next) => {
          dispatch({ type: 'chooseSource', source: next });

          if (next === 'scratch') {
            proposalStep?.onUnpick();
          }
        }}
      />
    );
  } else if (screen === 'proposal') {
    body = proposalStep?.content;
  } else {
    body = (
      <DetailsStep
        details={details}
        source={source}
        stewardDescription={stewardDescription}
        stewardsHint={stewardsHint}
        followersDescription={followersDescription}
        phasesGroup={phasesGroup}
        areDetailsOpen={areDetailsOpen}
        onOpenDetails={openDetails}
        errors={errors}
        stewards={stewards}
        suggestedStewards={suggestedStewards}
        onEdit={(patch) => {
          dispatch({ type: 'editDetails', patch });
          // An error stays until the person edits that field.
          if ('website' in patch) {
            setErrors({});
          }
        }}
        onNotBuilt={onNotBuilt}
        disabled={isSubmitting}
      />
    );
  }

  const isLastStep = screen === 'details';
  let isAnswered = isLastStep;
  if (screen === 'source') {
    isAnswered = source !== null;
  } else if (screen === 'proposal') {
    isAnswered = Boolean(proposalStep?.isAnswered);
  }

  let goBack: (() => void) | undefined;
  if (screen === 'proposal' || (isLastStep && source === 'scratch')) {
    goBack = () => dispatch({ type: 'back' });
  } else if (isLastStep && onBackToProposals) {
    goBack = onBackToProposals;
  }

  // A disabled submit button turns off implicit submission, so Enter is
  // handled here: it explains what is missing instead of doing nothing.
  const handleFormKeyDown = (event: KeyboardEvent<HTMLFormElement>) => {
    if (event.key !== 'Enter' || event.nativeEvent.isComposing) {
      return;
    }

    if (!isLastStep) {
      // The radio prevents Enter's default, so step 1 submits from here.
      if (
        event.target instanceof HTMLElement &&
        event.target.getAttribute('role') === 'radio'
      ) {
        event.preventDefault();
        submitSource();
      }

      return;
    }

    if (
      !event.defaultPrevented &&
      event.target instanceof HTMLInputElement &&
      isNameEmpty
    ) {
      event.preventDefault();
      askForName();
    }
  };

  return (
    <div className="flex h-dvh animate-in flex-col bg-muted fade-in slide-in-from-bottom-3 motion-reduce:animate-none">
      <Progress
        value={progressPercent(state)}
        aria-label={t('newProjectTitle')}
        getAriaValueText={() =>
          t('stepProgress', { current: step, total: totalSteps })
        }
        className="shrink-0 **:data-[slot=progress-indicator]:rounded-none *:data-[slot=progress-track]:h-1 *:data-[slot=progress-track]:rounded-none *:data-[slot=progress-track]:bg-accent-border"
      />

      {/* The sides share what the title leaves, so the title gets its width. */}
      <div className="flex h-15 shrink-0 items-center gap-4 border-b bg-background px-4 md:px-8">
        <div className="flex flex-1 basis-0">
          {goBack ? (
            <Button variant="link" disabled={isSubmitting} onClick={goBack}>
              <LuArrowLeft className="rtl:-scale-x-100" />
              {tShared('Back')}
            </Button>
          ) : null}
        </div>
        <div className="flex min-w-0 flex-col text-center">
          <span
            dir="auto"
            className="truncate font-serif text-label font-normal"
          >
            {title ?? t('newProjectTitle')}
          </span>
          {detail ? (
            <span className="truncate text-sm text-muted-foreground">
              {detail}
            </span>
          ) : null}
        </div>
        <div className="flex flex-1 basis-0 justify-end">
          <Button
            variant="outline"
            disabled={isSubmitting}
            onClick={() => onExit(screen)}
          >
            {tShared('Exit')}
          </Button>
        </div>
      </div>

      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
        <form
          noValidate
          onKeyDown={handleFormKeyDown}
          onSubmit={(event) => {
            event.preventDefault();

            if (isLastStep) {
              submitDetails();
            } else if (screen === 'proposal') {
              submitProposal();
            } else {
              submitSource();
            }
          }}
          className="mx-auto flex w-full max-w-lg flex-col px-4 pt-8 pb-40 sm:px-6"
        >
          {body}

          {/* An earlier step shows Continue only once something is picked. */}
          {isAnswered ? (
            <Button
              ref={submitButtonRef}
              type="submit"
              loading={isSubmitting}
              disabled={isLastStep && isNameEmpty}
              className="mt-6 w-full"
            >
              {isLastStep ? t('submitAction') : tShared('Continue')}
              <LuArrowRight className="rtl:-scale-x-100" />
            </Button>
          ) : null}
        </form>
      </div>
    </div>
  );
}

/**
 * Whether Escape belongs to the focused control: an open popup closes, and a
 * search with text clears, before Escape leaves the wizard.
 */
function isEscapeTakenByControl(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }

  if (target.closest('[role="listbox"], [role="menu"], [role="dialog"]')) {
    return true;
  }

  if (target.getAttribute('aria-expanded') === 'true') {
    return true;
  }

  return (
    target instanceof HTMLInputElement &&
    (target.getAttribute('role') === 'combobox' || target.type === 'search') &&
    target.value !== ''
  );
}
