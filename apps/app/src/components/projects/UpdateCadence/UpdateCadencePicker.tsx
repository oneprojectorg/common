'use client';

import {
  PROJECT_UPDATE_CADENCE_MONTHS,
  getNextCadenceDate,
} from '@op/common/client';
import { Button } from '@op/sense/Button';
import { Input } from '@op/sense/Input';
import { NativeSelect, NativeSelectOption } from '@op/sense/NativeSelect';
import { OptionBox } from '@op/sense/OptionBox';
import { RadioGroup, RadioGroupItem } from '@op/sense/RadioGroup';
import { CADENCE_DATES_MAX_COUNT } from '@op/types/cadence';
import { LuPlus, LuX } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import { useProjectDates } from '../projectDates';
import {
  type UpdateCadenceMode,
  type UpdateCadenceState,
  toUpdateCadenceMonths,
} from './updateCadence';

/**
 * Picks how often the stewards post an update: every few months, on dates of
 * their own, or no set cadence. The control of a mode shows under its card
 * while the card is checked. Each change calls `onChange` at once.
 */
export function UpdateCadencePicker({
  value,
  onChange,
  baseDay,
  isFirstUpdate,
  idPrefix,
  disabled = false,
}: {
  value: UpdateCadenceState;
  onChange: (value: UpdateCadenceState) => void;
  /** The `YYYY-MM-DD` day the next update counts from: the last update, or the start. */
  baseDay: string;
  /** Says "First update due" instead of "Next update due". */
  isFirstUpdate: boolean;
  /** Makes the ids of the controls unique on the page. */
  idPrefix: string;
  disabled?: boolean;
}) {
  const t = useTranslations('projects.cadence');
  const { formatDay } = useProjectDates();
  const modes: {
    mode: UpdateCadenceMode;
    label: string;
    description: string;
  }[] = [
    {
      mode: 'interval',
      label: t('intervalLabel'),
      description: t('intervalDescription'),
    },
    {
      mode: 'dates',
      label: t('datesLabel'),
      description: t('datesDescription'),
    },
    {
      mode: 'none',
      label: t('noSetCadence'),
      description: t('noneDescription'),
    },
  ];
  const dueDay = getNextCadenceDate({
    cadence: { kind: 'interval', months: value.months },
    after: baseDay,
  });

  return (
    <RadioGroup
      name={`${idPrefix}-update-cadence`}
      aria-label={t('pickerLabel')}
      value={value.mode}
      onValueChange={(next) => {
        const mode = modes.find((option) => option.mode === next)?.mode;
        if (mode) {
          onChange({ ...value, mode });
        }
      }}
      disabled={disabled}
      className="gap-3"
    >
      {modes.map(({ mode, label, description }) => {
        const id = `${idPrefix}-update-cadence-${mode}`;

        return (
          <div key={mode} className="flex flex-col gap-3">
            <OptionBox
              htmlFor={id}
              control={<RadioGroupItem id={id} value={mode} />}
              label={label}
              description={description}
              className="bg-background not-has-data-checked:hover:bg-muted"
            />
            {value.mode === 'interval' && mode === 'interval' ? (
              <div className="flex flex-wrap items-center gap-3 ps-4">
                <NativeSelect
                  aria-label={t('monthsLabel')}
                  value={String(value.months)}
                  onChange={(event) =>
                    onChange({
                      ...value,
                      months: toUpdateCadenceMonths(Number(event.target.value)),
                    })
                  }
                  disabled={disabled}
                  className="w-auto"
                >
                  {PROJECT_UPDATE_CADENCE_MONTHS.map((months) => (
                    <NativeSelectOption key={months} value={String(months)}>
                      {t('everyMonths', { months })}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
                {dueDay ? (
                  <p className="text-sm text-muted-foreground">
                    {isFirstUpdate
                      ? t('firstUpdateDuePreview', { date: formatDay(dueDay) })
                      : t('nextUpdateDuePreview', { date: formatDay(dueDay) })}
                  </p>
                ) : null}
              </div>
            ) : null}
            {value.mode === 'dates' && mode === 'dates' ? (
              <UpdateDatesField
                dates={value.dates}
                onChange={(dates) => onChange({ ...value, dates })}
                disabled={disabled}
              />
            ) : null}
          </div>
        );
      })}
    </RadioGroup>
  );
}

function UpdateDatesField({
  dates,
  onChange,
  disabled,
}: {
  dates: string[];
  onChange: (dates: string[]) => void;
  disabled: boolean;
}) {
  const t = useTranslations('projects.cadence');

  return (
    <div className="flex flex-col gap-2 ps-4">
      {dates.map((date, index) => (
        // A date can repeat or be empty, so its place is its identity.
        <div key={index} className="flex items-center gap-2">
          <Input
            type="date"
            aria-label={t('dateLabel', { number: index + 1 })}
            value={date}
            onChange={(event) =>
              onChange(
                dates.map((current, currentIndex) =>
                  currentIndex === index ? event.target.value : current,
                ),
              )
            }
            disabled={disabled}
            className="w-auto"
          />
          {dates.length > 1 ? (
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={t('removeDateAction')}
              onClick={() =>
                onChange(
                  dates.filter((_, currentIndex) => currentIndex !== index),
                )
              }
              disabled={disabled}
            >
              <LuX aria-hidden />
            </Button>
          ) : null}
        </div>
      ))}
      <Button
        variant="ghost"
        size="sm"
        onClick={() => onChange([...dates, ''])}
        disabled={disabled || dates.length >= CADENCE_DATES_MAX_COUNT}
        className="self-start"
      >
        <LuPlus aria-hidden />
        {t('addDateAction')}
      </Button>
    </div>
  );
}
