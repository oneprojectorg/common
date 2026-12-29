'use client';

import { OptionBox } from '@op/sense/OptionBox';
import { RadioGroup, RadioGroupItem } from '@op/sense/RadioGroup';

import { useTranslations } from '@/lib/i18n';

import {
  STEP_HEADING_ID,
  StepHeading,
} from '@/components/decisions/CreateProcessWizard/StepHeading';

import type { ProjectSource } from './flow';

export function SourceStep({
  source,
  onSourceChange,
}: {
  source: ProjectSource | null;
  onSourceChange: (source: ProjectSource) => void;
}) {
  const t = useTranslations('projects.createWizard');
  const options: { key: ProjectSource; label: string; description: string }[] =
    [
      {
        key: 'proposal',
        label: t('sourceProposalLabel'),
        description: t('sourceProposalDescription'),
      },
      {
        key: 'scratch',
        label: t('sourceScratchLabel'),
        description: t('sourceScratchDescription'),
      },
    ];

  return (
    <div className="flex flex-col gap-6">
      <StepHeading
        title={t('sourceHeading')}
        description={t('sourceDescription')}
      />
      <RadioGroup
        name="project-source"
        aria-labelledby={STEP_HEADING_ID}
        value={source}
        onValueChange={(next) => {
          if (next === 'proposal' || next === 'scratch') {
            onSourceChange(next);
          }
        }}
        className="gap-3"
      >
        {options.map((option) => {
          const id = `project-source-${option.key}`;

          return (
            <OptionBox
              key={option.key}
              htmlFor={id}
              control={<RadioGroupItem id={id} value={option.key} />}
              label={option.label}
              description={option.description}
              className="bg-background not-has-data-checked:hover:bg-muted"
            />
          );
        })}
      </RadioGroup>
    </div>
  );
}
