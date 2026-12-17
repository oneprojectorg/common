'use client';

import { Button } from '@op/sense/Button';
import { Field, FieldLabel } from '@op/sense/Field';
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
  InputGroupTextarea,
} from '@op/sense/InputGroup';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@op/sense/Select';
import { Tooltip, TooltipContent, TooltipTrigger } from '@op/sense/Tooltip';
import { useId, useState } from 'react';
import { LuPlus } from 'react-icons/lu';

import { type TranslationKey, useTranslations } from '@/lib/i18n';

import { CharacterCounter } from '../../collaboration/CharacterCounter';
import {
  AdminFieldErrors,
  LABEL_ERRORS,
  getErrorAria,
  pickErrors,
} from './AdminFieldErrors';

const NAME_MAX_LENGTH = 120;
const DESCRIPTION_MAX_LENGTH = 250;

interface AdminFieldTypeProps<Type extends string> {
  /** The picker's label, which names what the type decides on this form. */
  label: string;
  value: Type;
  options: readonly Type[];
  getOptionLabel: (type: Type) => string;
  /** Types a form has one of, offered only to the field that already is one. */
  taken?: readonly Type[];
  /** A type change moved the field to a new key, which remounts its card. */
  focuses?: boolean;
  onFocused?: () => void;
  onChange: (type: Type) => void;
}

interface AdminLockedFieldTypeProps {
  label: string;
  value: string;
  /** Says why the type can't change. */
  hint: string;
}

export function AdminFieldBasics<Type extends string>({
  field,
  type,
  lockedType,
  namePlaceholder,
  errors,
  onLabelChange,
  onDescriptionChange,
}: {
  field: { label: string; description?: string };
  /** Left out for a field whose type is fixed, such as the budget. */
  type?: AdminFieldTypeProps<Type>;
  /** In place of `type`, for a field whose type is shown but can't change. */
  lockedType?: AdminLockedFieldTypeProps;
  namePlaceholder?: string;
  /** The field's errors once a save attempt revealed them; the name's are shown here. */
  errors?: readonly TranslationKey[];
  onLabelChange: (label: string) => void;
  onDescriptionChange: (description: string) => void;
}) {
  const t = useTranslations();
  const id = useId();
  const [showsDescription, setShowsDescription] = useState(
    Boolean(field.description),
  );
  const showsNameCount = field.label.length >= NAME_MAX_LENGTH / 2;
  const nameErrors = pickErrors(errors, LABEL_ERRORS);
  const hasNameErrors = Boolean(nameErrors?.length);

  return (
    <>
      <div className="grid gap-2.5 sm:grid-cols-3">
        <Field
          data-field-error={hasNameErrors || undefined}
          className={
            type || lockedType
              ? 'min-w-0 sm:col-span-2'
              : 'min-w-0 sm:col-span-3'
          }
        >
          <FieldLabel htmlFor={`${id}-name`}>
            {t('decisions.processBuilder.fieldNameLabel')}
          </FieldLabel>
          <InputGroup className="bg-background">
            <InputGroupInput
              id={`${id}-name`}
              value={field.label}
              maxLength={NAME_MAX_LENGTH}
              required
              dir="auto"
              placeholder={namePlaceholder}
              {...getErrorAria(
                `${id}-name-error`,
                nameErrors,
                showsNameCount && `${id}-name-count`,
              )}
              onChange={(event) => onLabelChange(event.target.value)}
            />
            {showsNameCount ? (
              <InputGroupAddon align="inline-end">
                <CharacterCounter
                  id={`${id}-name-count`}
                  count={field.label.length}
                  max={NAME_MAX_LENGTH}
                />
              </InputGroupAddon>
            ) : null}
          </InputGroup>
          <AdminFieldErrors id={`${id}-name-error`} errors={nameErrors} />
        </Field>
        {type ? <AdminFieldType id={`${id}-type`} {...type} /> : null}
        {lockedType ? (
          <AdminLockedFieldType id={`${id}-type`} {...lockedType} />
        ) : null}
      </div>
      {showsDescription ? (
        <Field>
          <FieldLabel htmlFor={`${id}-description`}>
            {t('Description')}
          </FieldLabel>
          <InputGroup className="bg-background">
            {/* Starts one line tall and grows as the text wraps; a description
                is one paragraph, so Enter and pasted line breaks add none. */}
            <InputGroupTextarea
              id={`${id}-description`}
              autoFocus={!field.description}
              value={field.description ?? ''}
              maxLength={DESCRIPTION_MAX_LENGTH}
              rows={1}
              className="min-h-0"
              aria-describedby={`${id}-description-count`}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                }
              }}
              onChange={(event) =>
                onDescriptionChange(event.target.value.replace(/\r?\n/g, ' '))
              }
            />
            <InputGroupAddon align="block-end" className="justify-end">
              <CharacterCounter
                id={`${id}-description-count`}
                count={field.description?.length ?? 0}
                max={DESCRIPTION_MAX_LENGTH}
              />
            </InputGroupAddon>
          </InputGroup>
        </Field>
      ) : (
        <Button
          variant="link"
          size="inline"
          className="h-11 w-fit"
          onClick={() => setShowsDescription(true)}
        >
          <LuPlus className="size-4" aria-hidden />
          {t('decisions.processAdmin.fieldAddDescription')}
        </Button>
      )}
    </>
  );
}

function AdminFieldType<Type extends string>({
  id,
  label,
  value,
  options,
  getOptionLabel,
  taken = [],
  focuses = false,
  onFocused,
  onChange,
}: AdminFieldTypeProps<Type> & { id: string }) {
  // The field's own type stays listed, so a saved type outside the offered ones still shows its name.
  const typeOptions = [...new Set([...options, value])];
  const typeNames = Object.fromEntries(
    typeOptions.map((type) => [type, getOptionLabel(type)]),
  );

  return (
    <Field className="min-w-0">
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Select
        value={value}
        items={typeNames}
        onValueChange={(next) => {
          const type = typeOptions.find((option) => option === next);
          if (type) {
            onChange(type);
          }
        }}
      >
        <SelectTrigger
          id={id}
          autoFocus={focuses}
          onFocus={focuses ? onFocused : undefined}
          className="w-full bg-background"
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {typeOptions.map((type) => {
            const isTaken = type !== value && taken.includes(type);
            return (
              <SelectItem key={type} value={type} disabled={isTaken}>
                {typeNames[type]}
                {isTaken && <AlreadyAddedHint />}
              </SelectItem>
            );
          })}
        </SelectContent>
      </Select>
    </Field>
  );
}

// A disabled select takes no focus or pointer events, so the tooltip sits on a focusable wrapper.
function AdminLockedFieldType({
  id,
  label,
  value,
  hint,
}: AdminLockedFieldTypeProps & { id: string }) {
  return (
    <Field className="min-w-0">
      <FieldLabel id={`${id}-label`} htmlFor={id}>
        {label}
      </FieldLabel>
      <Tooltip>
        <TooltipTrigger
          render={
            <span
              tabIndex={0}
              role="group"
              aria-labelledby={`${id}-label`}
              aria-describedby={`${id}-hint`}
              className="block rounded-lg focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
            />
          }
        >
          <Select value={value} items={{ [value]: value }} disabled>
            <SelectTrigger id={id} className="w-full bg-background">
              <SelectValue />
            </SelectTrigger>
          </Select>
        </TooltipTrigger>
        <TooltipContent>{hint}</TooltipContent>
      </Tooltip>
      <span id={`${id}-hint`} className="sr-only">
        {hint}
      </span>
    </Field>
  );
}

export function AlreadyAddedHint() {
  const t = useTranslations('decisions.processBuilder');

  return (
    <span className="ms-auto text-muted-foreground">
      {t('fieldAlreadyAddedHint')}
    </span>
  );
}
