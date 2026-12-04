'use client';

import {
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@op/sense/Accordion';
import { Button } from '@op/sense/Button';
import { Field, FieldLabel } from '@op/sense/Field';
import { Popover, PopoverContent, PopoverTrigger } from '@op/sense/Popover';
import { RequiredAsterisk } from '@op/sense/RequiredAsterisk';
import { Separator } from '@op/sense/Separator';
import { DragHandle, type SortableItemControls } from '@op/sense/Sortable';
import { Switch } from '@op/sense/Switch';
import { cn } from '@op/sense/lib/utils';
import { type ReactNode, useEffect, useId, useRef } from 'react';
import { LuLock, LuSettings, LuTrash2 } from 'react-icons/lu';

import { type TranslationKey, useTranslations } from '@/lib/i18n';

/** One field of the review form: its row, and the editor it opens into. */
export function RubricFieldItem({
  id,
  label,
  isRequired,
  controls,
  errors,
  isNew,
  onNewComplete,
  onBlur,
  onRequiredChange,
  onDelete,
  children,
}: {
  id: string;
  /** The row's name: the field's label, or a fallback while it has none. */
  label: string;
  isRequired: boolean;
  /** From the list's Sortable; a pinned row has none, and shows a lock in the handle's place. */
  controls?: SortableItemControls;
  errors: TranslationKey[];
  isNew: boolean;
  onNewComplete: () => void;
  /** Focus left the row, so its errors can show. */
  onBlur: () => void;
  onRequiredChange: (isRequired: boolean) => void;
  onDelete: () => void;
  children: ReactNode;
}) {
  const t = useTranslations();
  const switchId = useId();
  const itemRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (isNew) {
      itemRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      itemRef.current
        ?.querySelector<HTMLInputElement>(
          '[data-slot="accordion-content"] input',
        )
        ?.focus({ preventScroll: true });
      onNewComplete();
    }
  }, [isNew, onNewComplete]);

  return (
    <AccordionItem
      ref={itemRef}
      value={id}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) {
          onBlur();
        }
      }}
      className={cn(
        'scroll-m-6 rounded-lg border not-last:border-b data-open:bg-muted',
        errors.length > 0 && 'border-destructive not-last:border-destructive',
      )}
    >
      <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-3 ps-4">
        {controls ? (
          <DragHandle
            {...controls.dragHandleProps}
            aria-label={t('decisions.processBuilder.dragFieldLabel', {
              field: label,
            })}
            className="size-6 self-center p-0 text-muted-foreground"
          />
        ) : (
          <span className="flex size-6 items-center justify-center self-center text-muted-foreground">
            <LuLock className="size-4" aria-hidden />
            <span className="sr-only">
              {t('decisions.processAdmin.rubricFieldPinned')}
            </span>
          </span>
        )}
        <AccordionTrigger className="items-center gap-3 py-4 pe-4 hover:no-underline">
          <RubricFieldLabel label={label} isRequired={isRequired} />
        </AccordionTrigger>
      </div>
      <AccordionContent className="flex flex-col gap-3 ps-13 pe-4 pt-3 sm:pe-10">
        {children}
        <Separator className="mt-4" />
        <div className="mt-1 flex items-center justify-between gap-3">
          <Popover>
            <PopoverTrigger
              render={
                <Button
                  variant="outline"
                  size="sm"
                  className="bg-background"
                  aria-label={t('decisions.processAdmin.fieldSettingsFor', {
                    field: label,
                  })}
                />
              }
            >
              <LuSettings className="size-4" aria-hidden />
              {t('decisions.processAdmin.fieldSettings')}
            </PopoverTrigger>
            <PopoverContent
              side="bottom"
              align="start"
              aria-label={t('decisions.processAdmin.fieldSettingsFor', {
                field: label,
              })}
              className="w-72"
            >
              <Field orientation="horizontal">
                <FieldLabel htmlFor={switchId}>
                  {t('decisions.processBuilder.requiredLabel')}
                </FieldLabel>
                <Switch
                  id={switchId}
                  className="ms-auto"
                  checked={isRequired}
                  onCheckedChange={onRequiredChange}
                />
              </Field>
            </PopoverContent>
          </Popover>
          <Button
            variant="destructive"
            size="sm"
            aria-label={t('decisions.processAdmin.fieldDeleteFor', {
              field: label,
            })}
            onClick={onDelete}
          >
            <LuTrash2 className="size-4" aria-hidden />
            {t('Delete')}
          </Button>
        </div>
      </AccordionContent>
      <div
        aria-live="polite"
        className={cn(
          'flex flex-col gap-1 ps-13 pe-4',
          errors.length > 0 && 'pb-3',
        )}
      >
        {errors.map((error) => (
          <p key={error} className="text-destructive">
            {t(error)}
          </p>
        ))}
      </div>
    </AccordionItem>
  );
}

/** A field that can't be changed: every field of a past phase's review form. */
export function RubricLockedField({
  label,
  isRequired,
}: {
  label: string;
  isRequired: boolean;
}) {
  const t = useTranslations();

  return (
    <div className="flex items-center gap-3 rounded-lg border px-4 py-4">
      <LuLock className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      <span className="sr-only">{t('decisions.processAdmin.fieldLocked')}</span>
      <span className="font-serif">
        <RubricFieldLabel label={label} isRequired={isRequired} />
      </span>
    </div>
  );
}

export function RubricFieldDragPreview({ label }: { label: string }) {
  return (
    <div className="rounded-lg border bg-background px-4 py-4 font-serif text-label shadow-lg">
      <bdi>{label}</bdi>
    </div>
  );
}

function RubricFieldLabel({
  label,
  isRequired,
}: {
  label: string;
  isRequired: boolean;
}) {
  const t = useTranslations('decisions.processBuilder');

  return (
    <span className="min-w-0 flex-1 text-start text-label wrap-anywhere">
      <bdi>{label}</bdi>
      {isRequired ? (
        <>
          <RequiredAsterisk />
          <span className="sr-only">, {t('requiredLabel')}</span>
        </>
      ) : null}
    </span>
  );
}
