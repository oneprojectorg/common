'use client';

import { Button } from '@op/sense/Button';
import { Field, FieldLabel } from '@op/sense/Field';
import { Input } from '@op/sense/Input';
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from '@op/sense/InputGroup';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@op/sense/Select';
import { cn } from '@op/sense/lib/utils';
import { useId, useState } from 'react';
import { LuPlus } from 'react-icons/lu';

import { type TranslationKey, useTranslations } from '@/lib/i18n';

import { CRITERION_TYPE_REGISTRY } from '../ProcessBuilder/stepContent/rubric/rubricCriterionRegistry';
import type { CriterionView, RubricCriterionType } from '../rubricTemplate';

const NAME_MAX_LENGTH = 50;
const DESCRIPTION_MAX_LENGTH = 250;

/** The types an admin can pick, in the order the menu offers them. */
export const RUBRIC_TYPES = [
  'scored',
  'yes_no',
  'single_select',
  'long_text',
] as const satisfies RubricCriterionType[];

export type RubricFieldType = (typeof RUBRIC_TYPES)[number];

export function isRubricFieldType(
  type: RubricCriterionType,
): type is RubricFieldType {
  return RUBRIC_TYPES.some((option) => option === type);
}

/** The review form's names for those types. */
export const RUBRIC_TYPE_LABEL: Record<RubricFieldType, TranslationKey> = {
  scored: 'decisions.processAdmin.rubricTypeScored',
  yes_no: 'decisions.processAdmin.rubricTypeYesNo',
  single_select: 'decisions.processAdmin.rubricTypeSingleSelect',
  long_text: 'decisions.processAdmin.rubricTypeLongText',
};

const NAME_PLACEHOLDER: Record<RubricFieldType, TranslationKey> = {
  scored: 'decisions.processAdmin.rubricNamePlaceholderScored',
  yes_no: 'decisions.processAdmin.rubricNamePlaceholderYesNo',
  single_select: 'decisions.processAdmin.rubricNamePlaceholderSingleSelect',
  long_text: 'decisions.processAdmin.rubricNamePlaceholderLongText',
};

/** What a field asks and how it is scored, then its description. */
export function RubricFieldBasics({
  criterion,
  isTypeFixed = false,
  onLabelChange,
  onTypeChange,
  onDescriptionChange,
}: {
  criterion: CriterionView;
  /** The answers are fixed, as on the recommendation, so there is no type to pick. */
  isTypeFixed?: boolean;
  onLabelChange: (label: string) => void;
  onTypeChange?: (type: RubricCriterionType) => void;
  onDescriptionChange: (description: string) => void;
}) {
  const t = useTranslations();
  const id = useId();
  const [showsDescription, setShowsDescription] = useState(
    Boolean(criterion.description),
  );
  const [isDescriptionAdded, setIsDescriptionAdded] = useState(false);
  const type = criterion.criterionType;
  // A saved type the menu doesn't offer stays listed, so the picker can still name it.
  const typeOptions = [
    ...new Set<RubricCriterionType>([...RUBRIC_TYPES, type]),
  ];
  const namePlaceholder = isRubricFieldType(type)
    ? NAME_PLACEHOLDER[type]
    : undefined;
  const typeNames = Object.fromEntries(
    typeOptions.map((option) => [
      option,
      t(
        isRubricFieldType(option)
          ? RUBRIC_TYPE_LABEL[option]
          : CRITERION_TYPE_REGISTRY[option].labelKey,
      ),
    ]),
  );

  return (
    <>
      <div className="grid gap-2.5 sm:grid-cols-3">
        <Field
          className={cn(
            'min-w-0',
            isTypeFixed ? 'sm:col-span-3' : 'sm:col-span-2',
          )}
        >
          <FieldLabel htmlFor={`${id}-name`}>
            {t('decisions.processBuilder.fieldNameLabel')}
          </FieldLabel>
          <Input
            id={`${id}-name`}
            value={criterion.label}
            maxLength={NAME_MAX_LENGTH}
            required
            dir="auto"
            placeholder={namePlaceholder ? t(namePlaceholder) : undefined}
            className="bg-background"
            onChange={(event) => onLabelChange(event.target.value)}
          />
        </Field>
        {isTypeFixed ? null : (
          <Field className="min-w-0">
            <FieldLabel htmlFor={`${id}-type`}>
              {t('decisions.processAdmin.rubricScoredBy')}
            </FieldLabel>
            <Select
              value={type}
              items={typeNames}
              onValueChange={(value) => {
                const next = RUBRIC_TYPES.find((option) => option === value);
                if (next) {
                  onTypeChange?.(next);
                }
              }}
            >
              <SelectTrigger id={`${id}-type`} className="w-full bg-background">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {typeOptions.map((option) => (
                  <SelectItem key={option} value={option}>
                    {typeNames[option]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        )}
      </div>
      {showsDescription ? (
        <Field>
          <FieldLabel htmlFor={`${id}-description`}>
            {t('Description')}
          </FieldLabel>
          <InputGroup className="bg-background">
            <InputGroupInput
              autoFocus={isDescriptionAdded}
              id={`${id}-description`}
              value={criterion.description ?? ''}
              maxLength={DESCRIPTION_MAX_LENGTH}
              dir="auto"
              onChange={(event) => onDescriptionChange(event.target.value)}
            />
            <InputGroupAddon align="inline-end">
              {t('decisions.processBuilder.characterCount', {
                count: criterion.description?.length ?? 0,
                max: DESCRIPTION_MAX_LENGTH,
              })}
            </InputGroupAddon>
          </InputGroup>
        </Field>
      ) : (
        <Button
          variant="link"
          size="inline"
          className="h-11 w-fit"
          onClick={() => {
            setShowsDescription(true);
            setIsDescriptionAdded(true);
          }}
        >
          <LuPlus className="size-4" aria-hidden />
          {t('decisions.processAdmin.fieldAddDescription')}
        </Button>
      )}
    </>
  );
}
