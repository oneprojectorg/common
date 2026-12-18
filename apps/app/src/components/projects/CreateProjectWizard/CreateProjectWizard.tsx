'use client';

import { Button } from '@op/sense/Button';
import { Header2 } from '@op/sense/Header';
import { Progress } from '@op/sense/Progress';
import { useEffect, useReducer, useRef, useState } from 'react';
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
  INITIAL_STATE,
  TOTAL_STEPS,
  type WizardScreen,
  getCreateProjectValues,
  getDetailsErrors,
  progressPercent,
  stepOf,
  wizardReducer,
} from './flow';

export function CreateProjectWizard({
  stewards,
  onSubmit,
  onExit,
  onNotBuilt,
  isSubmitting = false,
}: {
  stewards: ProjectSteward[];
  onSubmit: (values: CreateProjectValues) => void;
  onExit: (screen: WizardScreen) => void;
  /** Called by the parts of the flow that have no backend yet. */
  onNotBuilt: (action: NotBuiltYetAction) => void;
  isSubmitting?: boolean;
}) {
  const t = useTranslations('projects.createWizard');
  const tShared = useTranslations();
  const [state, dispatch] = useReducer(wizardReducer, INITIAL_STATE);
  const { screen, source, details } = state;
  const [errors, setErrors] = useState<DetailsErrors>({});
  const step = stepOf(screen);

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

  // Focus the new step's heading so it is announced; not on mount.
  const hasStepped = useRef(false);

  useEffect(() => {
    if (!hasStepped.current) {
      hasStepped.current = true;

      return;
    }

    document.getElementById(STEP_HEADING_ID)?.focus();
  }, [screen]);

  const submitSource = () => {
    if (source === 'proposal') {
      onNotBuilt('wizard_source_proposal');
      return;
    }

    dispatch({ type: 'next' });
  };

  const submitDetails = () => {
    if (isSubmitting) {
      return;
    }

    const nextErrors = getDetailsErrors(details);
    setErrors(nextErrors);

    if (nextErrors.name) {
      document.getElementById(NAME_INPUT_ID)?.focus();
      return;
    }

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
        onSourceChange={(next) =>
          dispatch({ type: 'chooseSource', source: next })
        }
      />
    );
  } else {
    body = (
      <DetailsStep
        details={details}
        errors={errors}
        stewards={stewards}
        onEdit={(patch) => {
          dispatch({ type: 'editDetails', patch });
          // An error stays until the person edits that field.
          if ('name' in patch || 'website' in patch) {
            setErrors((current) => ({
              name: 'name' in patch ? undefined : current.name,
              website: 'website' in patch ? undefined : current.website,
            }));
          }
        }}
        onNotBuilt={onNotBuilt}
        disabled={isSubmitting}
      />
    );
  }

  const isLastStep = screen === 'details';

  return (
    <div className="flex h-dvh flex-col bg-muted">
      <Progress
        value={progressPercent(screen)}
        aria-label={t('newProjectTitle')}
        getAriaValueText={() =>
          t('stepProgress', { current: step, total: TOTAL_STEPS })
        }
        className="h-1 shrink-0 rounded-none **:data-[slot=progress-indicator]:rounded-s-none **:data-[slot=progress-track]:rounded-none"
      />

      <div className="grid h-14 shrink-0 grid-cols-3 items-center gap-3 px-4 sm:px-6">
        <div>
          {isLastStep ? (
            <Button
              variant="link"
              disabled={isSubmitting}
              onClick={() => dispatch({ type: 'back' })}
            >
              <LuArrowLeft className="rtl:-scale-x-100" />
              {tShared('Back')}
            </Button>
          ) : null}
        </div>
        <Header2 className="truncate text-center text-label">
          {t('newProjectTitle')}
        </Header2>
        <div className="flex justify-end">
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
          onSubmit={(event) => {
            event.preventDefault();

            if (isLastStep) {
              submitDetails();
            } else {
              submitSource();
            }
          }}
          className="mx-auto flex w-full max-w-lg flex-col px-4 pt-8 pb-12 sm:px-6"
        >
          {body}

          {/* Step 1 shows Continue only once something is picked. */}
          {isLastStep || source ? (
            <div className="mt-8 flex justify-center">
              <Button
                ref={submitButtonRef}
                type="submit"
                loading={isSubmitting}
                className="min-w-32"
              >
                {isLastStep ? t('submitAction') : tShared('Continue')}
                <LuArrowRight className="rtl:-scale-x-100" />
              </Button>
            </div>
          ) : null}
        </form>
      </div>
    </div>
  );
}
