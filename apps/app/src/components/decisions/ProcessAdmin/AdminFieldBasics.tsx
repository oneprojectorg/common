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
import { useEffect, useId, useRef, useState } from 'react';
import { LuPlus } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import { FIELD_TYPE_REGISTRY } from '../ProcessBuilder/stepContent/template/fieldRegistry';
import type { FieldType, FieldView } from '../proposalTemplate';

const NAME_MAX_LENGTH = 50;
const DESCRIPTION_MAX_LENGTH = 250;

/** The two decisions that make a field, its name and its type, then its description. */
export function AdminFieldBasics({
  field,
  types,
  disabledTypes,
  onLabelChange,
  onTypeChange,
  onDescriptionChange,
}: {
  field: FieldView;
  types: FieldType[];
  disabledTypes: FieldType[];
  onLabelChange: (label: string) => void;
  onTypeChange: (type: FieldType) => void;
  onDescriptionChange: (description: string) => void;
}) {
  const t = useTranslations();
  const id = useId();
  const descriptionRef = useRef<HTMLInputElement>(null);
  const [showsDescription, setShowsDescription] = useState(
    Boolean(field.description),
  );
  const [focusDescription, setFocusDescription] = useState(false);
  // The field's own type stays listed, so a saved type outside the offered ones still shows its name.
  const typeOptions = [...new Set([...types, field.fieldType])];
  const typeNames = Object.fromEntries(
    typeOptions.map((type) => [type, t(FIELD_TYPE_REGISTRY[type].labelKey)]),
  );

  useEffect(() => {
    if (focusDescription) {
      descriptionRef.current?.focus();
      setFocusDescription(false);
    }
  }, [focusDescription]);

  return (
    <>
      <div className="grid gap-2.5 sm:grid-cols-3">
        <Field className="min-w-0 sm:col-span-2">
          <FieldLabel htmlFor={`${id}-name`}>
            {t('decisions.processBuilder.fieldNameLabel')}
          </FieldLabel>
          <Input
            id={`${id}-name`}
            value={field.label}
            maxLength={NAME_MAX_LENGTH}
            required
            dir="auto"
            className="bg-background"
            onChange={(event) => onLabelChange(event.target.value)}
          />
        </Field>
        <Field className="min-w-0">
          <FieldLabel htmlFor={`${id}-type`}>
            {t('decisions.processBuilder.fieldTypeLabel')}
          </FieldLabel>
          <Select
            value={field.fieldType}
            items={typeNames}
            onValueChange={(value) => {
              const type = typeOptions.find((option) => option === value);
              if (type) {
                onTypeChange(type);
              }
            }}
          >
            <SelectTrigger id={`${id}-type`} className="w-full bg-background">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {typeOptions.map((type) => (
                <SelectItem
                  key={type}
                  value={type}
                  disabled={disabledTypes.includes(type)}
                >
                  {typeNames[type]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
      </div>
      {showsDescription ? (
        <Field>
          <FieldLabel htmlFor={`${id}-description`}>
            {t('Description')}
          </FieldLabel>
          <InputGroup className="bg-background">
            <InputGroupInput
              ref={descriptionRef}
              id={`${id}-description`}
              value={field.description ?? ''}
              maxLength={DESCRIPTION_MAX_LENGTH}
              dir="auto"
              onChange={(event) => onDescriptionChange(event.target.value)}
            />
            <InputGroupAddon align="inline-end">
              {t('decisions.processBuilder.characterCount', {
                count: field.description?.length ?? 0,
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
            setFocusDescription(true);
          }}
        >
          <LuPlus className="size-4" aria-hidden />
          {t('decisions.processAdmin.fieldAddDescription')}
        </Button>
      )}
    </>
  );
}
