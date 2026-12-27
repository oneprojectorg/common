'use client';

import { Button } from '@op/sense/Button';
import { useState } from 'react';
import { LuClock } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import { UpdateCadencePicker } from './UpdateCadencePicker';
import {
  getUpdateCadenceInput,
  type UpdateCadenceState,
} from './updateCadence';
import { useUpdateCadenceText } from './useUpdateCadenceText';

/**
 * The update cadence of a project being created: a line that says it, with
 * Change, which opens the picker in place.
 */
export function UpdateCadenceField({
  value,
  onChange,
  today,
  idPrefix,
  onOpen,
  disabled,
}: {
  value: UpdateCadenceState;
  onChange: (value: UpdateCadenceState) => void;
  /** The `YYYY-MM-DD` day the first update counts from. */
  today: string;
  idPrefix: string;
  /** Called when the person opens the picker. */
  onOpen: () => void;
  disabled: boolean;
}) {
  const t = useTranslations('projects.cadence');
  const tShared = useTranslations();
  const getCadenceText = useUpdateCadenceText();
  const [isOpen, setIsOpen] = useState(false);

  if (isOpen) {
    return (
      <UpdateCadencePicker
        value={value}
        onChange={onChange}
        baseDay={today}
        isFirstUpdate
        idPrefix={idPrefix}
        disabled={disabled}
      />
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border bg-background px-4 py-3 text-base sm:flex-nowrap">
      <LuClock className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      {/* Below `sm` the sentence takes its own row under the icon and Change. */}
      <p className="order-last basis-full text-base text-foreground sm:order-none sm:flex-1 sm:basis-auto">
        {t('summary', {
          cadence: getCadenceText(getUpdateCadenceInput(value)),
        })}
      </p>
      <Button
        variant="ghost"
        size="sm"
        aria-label={t('changeAction')}
        disabled={disabled}
        onClick={() => {
          setIsOpen(true);
          onOpen();
        }}
        className="ms-auto -me-2 shrink-0 text-primary sm:ms-0"
      >
        {tShared('Change')}
      </Button>
    </div>
  );
}
