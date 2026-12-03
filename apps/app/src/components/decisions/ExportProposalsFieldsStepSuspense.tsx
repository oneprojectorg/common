'use client';

import { Button } from '@op/sense/Button';
import { Checkbox } from '@op/sense/Checkbox';
import {
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@op/sense/Dialog';
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from '@op/sense/Field';
import { ScrollArea } from '@op/sense/ScrollArea';
import { cn } from '@op/sense/lib/utils';
import { type ReactNode, useId } from 'react';

import { type TranslationKey, useTranslations } from '@/lib/i18n';

import {
  ExportRunTruncationNotice,
  focusIfFocusWasLost,
} from './ExportProposalsDialog';
import { getFieldLabelKey } from './ProcessBuilder/stepContent/template/fieldRegistry';
import type {
  ListedProposalExportField,
  ProposalExportFieldType,
} from './proposalExportFields';
import {
  type ExportProposalsRunState,
  isExportRunInProgress,
} from './useExportProposalsRun';
import { useListedProposalExportFields } from './useListedProposalExportFields';

interface ExportProposalsFieldsStepSuspenseProps {
  processInstanceId: string;
  phaseId: string;
  run: ExportProposalsRunState;
  chosenKeys: ReadonlySet<string>;
  onChosenKeysChange: (chosenKeys: ReadonlySet<string>) => void;
  onBack: () => void;
  /** The footer's primary control, usually the run's action. */
  primaryAction: ReactNode;
}

const FIELD_TYPE_LABEL_KEYS: Record<ProposalExportFieldType, TranslationKey> = {
  short_text: getFieldLabelKey('short_text'),
  long_text: getFieldLabelKey('long_text'),
  dropdown: getFieldLabelKey('dropdown'),
  location: getFieldLabelKey('location'),
  money: getFieldLabelKey('money'),
  number: 'decisions.proposals.exportFieldTypeNumber',
  person: 'decisions.proposals.exportFieldTypePerson',
  setByCommon: 'decisions.proposals.exportFieldTypeSetByCommon',
  dateSetByCommon: 'decisions.proposals.exportFieldTypeDateSetByCommon',
};

export const ExportProposalsFieldsStepSuspense = ({
  processInstanceId,
  phaseId,
  run,
  chosenKeys,
  onChosenKeysChange,
  onBack,
  primaryAction,
}: ExportProposalsFieldsStepSuspenseProps) => {
  const t = useTranslations();
  const fields = useListedProposalExportFields({ processInstanceId, phaseId });
  const id = useId();
  const titleId = `${id}-title`;
  const disabled = isExportRunInProgress(run);
  const isChecked = (field: ListedProposalExportField) =>
    field.locked || chosenKeys.has(field.key);
  const checkedCount = fields.filter(isChecked).length;
  const isEveryFieldChecked = checkedCount === fields.length;

  const handleFieldCheckedChange = (key: string, checked: boolean) => {
    const next = new Set(chosenKeys);
    if (checked) {
      next.add(key);
    } else {
      next.delete(key);
    }
    onChosenKeysChange(next);
  };

  const handleSelectAllOrClear = () => {
    onChosenKeysChange(
      new Set(isEveryFieldChecked ? [] : fields.map((field) => field.key)),
    );
  };

  return (
    <>
      <DialogHeader className="gap-1 border-b-0 p-0 pe-9">
        <DialogTitle
          id={titleId}
          ref={focusIfFocusWasLost}
          tabIndex={-1}
          className="outline-none"
        >
          {t('decisions.proposals.exportChooseFieldsTitle')}
        </DialogTitle>
        <DialogDescription>
          {t('decisions.proposals.exportChooseFieldsDescription')}
        </DialogDescription>
      </DialogHeader>
      {/* Shrinks below its cap when the dialog reaches the viewport's height.
          The one-row grid gives the viewport a definite height under a max height. */}
      <ScrollArea className="-mx-6 grid max-h-96 min-h-0 shrink grid-rows-1">
        <FieldGroup
          role="group"
          aria-labelledby={titleId}
          className="gap-3 px-6"
        >
          {fields.map((field) => (
            <ExportFieldCheckbox
              key={field.key}
              field={field}
              checked={isChecked(field)}
              disabled={disabled}
              typeLabel={
                field.type ? t(FIELD_TYPE_LABEL_KEYS[field.type]) : undefined
              }
              onCheckedChange={(checked) =>
                handleFieldCheckedChange(field.key, checked)
              }
            />
          ))}
        </FieldGroup>
      </ScrollArea>
      <ExportRunTruncationNotice run={run} />
      <DialogFooter className="bg-popover px-0 pt-4 pb-0">
        <div className="flex items-center gap-2 sm:me-auto">
          <p
            aria-live="polite"
            className="text-base text-muted-foreground tabular-nums"
          >
            {t('decisions.proposals.exportChosenFieldsCount', {
              chosen: checkedCount,
              total: fields.length,
            })}
          </p>
          <Button
            variant="link"
            size="inline"
            disabled={disabled}
            onClick={handleSelectAllOrClear}
          >
            {isEveryFieldChecked ? t('Clear') : t('Select all')}
          </Button>
        </div>
        <Button variant="ghost" onClick={onBack}>
          {t('Back')}
        </Button>
        {primaryAction}
      </DialogFooter>
    </>
  );
};

const ExportFieldCheckbox = ({
  field,
  checked,
  disabled,
  typeLabel,
  onCheckedChange,
}: {
  field: ListedProposalExportField;
  checked: boolean;
  disabled: boolean;
  typeLabel?: string;
  onCheckedChange: (checked: boolean) => void;
}) => {
  const t = useTranslations();
  const id = useId();
  const checkboxId = `${id}-checkbox`;
  const descriptionId = `${id}-description`;
  const description =
    field.locked && typeLabel
      ? t('decisions.proposals.exportFieldLockedDescription', {
          type: typeLabel,
        })
      : typeLabel;

  return (
    <Field orientation="horizontal" data-disabled={disabled}>
      <Checkbox
        id={checkboxId}
        checked={checked}
        disabled={disabled || field.locked}
        aria-describedby={description ? descriptionId : undefined}
        onCheckedChange={onCheckedChange}
      />
      <FieldContent className="gap-0">
        <FieldLabel
          htmlFor={checkboxId}
          className={cn('font-normal', field.locked && 'text-muted-foreground')}
        >
          <bdi>{field.label}</bdi>
        </FieldLabel>
        {description ? (
          <FieldDescription id={descriptionId}>{description}</FieldDescription>
        ) : null}
      </FieldContent>
    </Field>
  );
};
