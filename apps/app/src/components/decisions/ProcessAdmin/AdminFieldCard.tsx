'use client';

import {
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@op/sense/Accordion';
import { Button } from '@op/sense/Button';
import { Popover, PopoverContent, PopoverTrigger } from '@op/sense/Popover';
import { RequiredAsterisk } from '@op/sense/RequiredAsterisk';
import { Separator } from '@op/sense/Separator';
import { DragHandle, type SortableItemControls } from '@op/sense/Sortable';
import { cn } from '@op/sense/lib/utils';
import { type ReactNode, useEffect, useRef } from 'react';
import { LuLock, LuSettings, LuTrash2 } from 'react-icons/lu';

import { type TranslationKey, useTranslations } from '@/lib/i18n';

/** One field of the phase form: its row, and the editor it opens into. */
export function AdminFieldItem({
  id,
  label,
  isRequired,
  controls,
  errors,
  isNew,
  onNewComplete,
  onBlur,
  settings,
  isSettingsOpen,
  onSettingsOpenChange,
  isSettingsFocusHeld = false,
  onDelete,
  children,
}: {
  id: string;
  /** The row's name: the field's label, or a fallback while it has none. */
  label: string;
  isRequired: boolean;
  controls: SortableItemControls;
  errors: TranslationKey[];
  isNew: boolean;
  onNewComplete: () => void;
  /** Focus left the card, so its errors can show. */
  onBlur: () => void;
  /** What the Settings popover holds; no Settings button without it. */
  settings?: ReactNode;
  /** Held by the list, so the popover stays open when a re-keyed card remounts. */
  isSettingsOpen?: boolean;
  onSettingsOpenChange?: (isOpen: boolean) => void;
  /** The popover opens without moving focus, because a control inside takes it. */
  isSettingsFocusHeld?: boolean;
  onDelete: () => void;
  children: ReactNode;
}) {
  const t = useTranslations();
  const itemRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (isNew) {
      itemRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      const input = itemRef.current?.querySelector<HTMLInputElement>(
        '[data-slot="accordion-content"] input',
      );
      input?.focus({ preventScroll: true });
      input?.select();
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
        <DragHandle
          {...controls.dragHandleProps}
          aria-label={t('decisions.processBuilder.dragFieldLabel', {
            field: label,
          })}
          className="size-6 self-center p-0 text-muted-foreground"
        />
        <AccordionTrigger className="items-center gap-3 py-4 pe-4 hover:no-underline">
          <FieldRowLabel label={label} isRequired={isRequired} />
        </AccordionTrigger>
      </div>
      <AccordionContent className="flex flex-col gap-3 ps-13 pe-4 pt-3 sm:pe-10">
        {children}
        <Separator className="mt-4" />
        <div className="mt-1 flex items-center justify-between gap-3">
          {settings ? (
            <Popover open={isSettingsOpen} onOpenChange={onSettingsOpenChange}>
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
                align="start"
                aria-label={t('decisions.processAdmin.fieldSettingsFor', {
                  field: label,
                })}
                className="w-80"
                initialFocus={isSettingsFocusHeld ? false : undefined}
              >
                <div className="flex flex-col gap-4">{settings}</div>
              </PopoverContent>
            </Popover>
          ) : (
            <span />
          )}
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
        className="flex flex-col gap-1 ps-13 pe-4 pb-3 empty:hidden"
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

/** A field that stays as it is: the Title, or every field of a read-only form. */
export function AdminLockedField({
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
        <FieldRowLabel label={label} isRequired={isRequired} />
      </span>
    </div>
  );
}

export function AdminFieldDragPreview({ label }: { label: string }) {
  return (
    <div className="rounded-lg border bg-background px-4 py-4 font-serif text-label shadow-lg">
      <bdi>{label}</bdi>
    </div>
  );
}

function FieldRowLabel({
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
