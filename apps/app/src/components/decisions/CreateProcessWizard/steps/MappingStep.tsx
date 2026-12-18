'use client';

import type { ProcessNoun } from '@op/common/client';
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@op/sense/Accordion';
import { useState } from 'react';
import { LuCircleCheckBig } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import { DevelopPlaceholderBadge } from '../../DevelopPlaceholderPhaseCard';
import { getDevelopNoun } from '../../developPlaceholder';
import { Callout } from '../Callout';
import { StepHeading } from '../StepHeading';
import { PHASE_CAPABILITIES, describeOther } from '../phases';
import type { WizardAnswers, WizardPhase } from '../types';
import { CAPABILITY_ICONS } from './capabilityIcons';
import { PhaseVisual } from './phaseVisuals/PhaseVisual';

export function MappingStep({
  phases,
  answers,
}: {
  phases: WizardPhase[];
  answers: WizardAnswers;
}) {
  const t = useTranslations('decisions.createWizard');
  const [open, setOpen] = useState<number | null>(0);
  const recap = answers.type === 'other' ? describeOther(answers, t) : null;
  const developedNoun = getDevelopNoun(answers.type);

  return (
    <div className="flex flex-col gap-6">
      {/* Narrow enough that the title balances over two lines at every width. */}
      <StepHeading
        title={t('mappingHeading')}
        description={t('mappingDescription')}
        className="mx-auto max-w-md"
      />

      {recap ? (
        <Callout icon={LuCircleCheckBig} title={t('recapHeading')}>
          {recap} {t('recapHint')}
        </Callout>
      ) : null}

      <div className="relative">
        {/* Outside the `ol`: it may only contain `li`. */}
        {phases.length > 1 ? (
          <span
            aria-hidden
            className="absolute start-4.25 top-2.75 bottom-2.75 w-0.5 -translate-x-1/2 bg-border rtl:translate-x-1/2"
          />
        ) : null}

        <Accordion
          value={open === null ? [] : [open]}
          onValueChange={(next) => {
            const added = next.find(
              (value) => typeof value === 'number' && value !== open,
            );

            setOpen(typeof added === 'number' ? added : null);
          }}
          // WebKit drops the implicit list role from flex lists.
          render={<ol role="list" />}
          className="gap-3"
        >
          {phases.map((phase, index) => (
            <PhaseRow
              key={`${phase.name}-${index}`}
              phase={phase}
              step={index}
              developedNoun={developedNoun}
            />
          ))}
        </Accordion>
      </div>
    </div>
  );
}

function PhaseRow({
  phase,
  step,
  developedNoun,
}: {
  phase: WizardPhase;
  step: number;
  developedNoun: ProcessNoun;
}) {
  const t = useTranslations('decisions.createWizard');
  const tDecisions = useTranslations('decisions');
  const kind = t(`${phase.kind}Phase`);
  // Develop phases are coming soon: the badge sits beside the type, not in its place,
  // on the outside of it: before it at the end of a closed row, after it under an open title.
  const isComingSoon = phase.kind === 'develop';
  const badge = isComingSoon ? (
    <DevelopPlaceholderBadge isSkipped={false} />
  ) : null;

  return (
    <AccordionItem
      value={step}
      render={<li role="listitem" />}
      className="group/item flex items-start gap-4 border-none"
    >
      <span
        aria-hidden
        className="relative mt-2.75 grid size-8.5 shrink-0 place-items-center rounded-full border-2 border-border bg-background text-sm text-muted-foreground transition-[margin,background-color,border-color,color] group-data-open/item:mt-4.25 group-data-open/item:border-primary group-data-open/item:bg-primary group-data-open/item:font-strong group-data-open/item:text-primary-foreground motion-reduce:transition-none"
      >
        {step + 1}
      </span>

      <div className="relative min-w-0 flex-1 overflow-hidden rounded-lg border bg-background">
        {/* An aria-label would replace the visible name. The tag shows in one of two places, so both are hidden and the heading reads it once. */}
        <AccordionTrigger className="w-full items-baseline gap-4 rounded-none border-0 px-5 py-3.5 hover:bg-muted/40 hover:no-underline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring aria-expanded:pt-5 aria-expanded:pb-6 **:data-[slot=accordion-trigger-icon]:hidden sm:group-data-open/item:w-3/5">
          <span className="sr-only">
            {t('stepOrdinal', { step: step + 1 })}
          </span>
          <span className="flex min-w-0 flex-col gap-0.5">
            <span className="truncate">{t(phase.name)}</span>
            <span
              aria-hidden
              className="hidden items-center gap-2 font-sans text-sm font-normal tracking-normal text-muted-foreground group-aria-expanded/accordion-trigger:flex"
            >
              {kind}
              {badge}
            </span>
          </span>
          <span
            aria-hidden
            className="flex shrink-0 items-center gap-2 font-sans text-sm font-normal tracking-normal text-muted-foreground transition-[opacity,visibility] duration-200 ease-out group-aria-expanded/accordion-trigger:invisible group-aria-expanded/accordion-trigger:opacity-0 motion-reduce:transition-none"
          >
            {badge}
            {kind}
          </span>
          <span className="sr-only">{kind}</span>
          {isComingSoon ? (
            <span className="sr-only">
              {tDecisions('developPlaceholderComingSoonLabel')}
            </span>
          ) : null}
        </AccordionTrigger>

        <AccordionContent className="pt-0 pb-0">
          <div className="flex min-w-0 flex-col px-5 pb-6 sm:w-3/5">
            <ul role="list" className="flex flex-col gap-2">
              {PHASE_CAPABILITIES[phase.kind].map((capability) => {
                const Icon = CAPABILITY_ICONS[capability];

                return (
                  <li key={capability} className="flex items-start gap-2.5">
                    <Icon
                      className="mt-0.5 size-4.5 shrink-0 text-muted-foreground"
                      aria-hidden
                    />
                    <span className="text-base">
                      {t(capability, { noun: developedNoun })}
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>

          <PhaseVisual
            kind={phase.kind}
            className="aspect-4/3 transition-opacity duration-200 ease-out in-data-ending-style:opacity-0 in-data-starting-style:opacity-0 motion-reduce:transition-none sm:absolute sm:inset-y-0 sm:end-0 sm:aspect-auto sm:w-2/5"
          />
        </AccordionContent>
      </div>
    </AccordionItem>
  );
}
