'use client';

import {
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@op/sense/Accordion';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@op/sense/AlertDialog';
import { Button } from '@op/sense/Button';
import { Popover, PopoverContent, PopoverTrigger } from '@op/sense/Popover';
import { RequiredAsterisk } from '@op/sense/RequiredAsterisk';
import { Separator } from '@op/sense/Separator';
import { DragHandle, type SortableItemControls } from '@op/sense/Sortable';
import { cn } from '@op/sense/lib/utils';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { LuLock, LuSettings, LuTrash2 } from 'react-icons/lu';

import { type TranslationKey, useTranslations } from '@/lib/i18n';

export type FieldDeleteBlock = { title: string; description: ReactNode };

type AdminFieldCardPlacement =
  | { controls: SortableItemControls; pinnedLabel?: never }
  | {
      controls?: never;
      /** Names the lock shown in the drag handle's place on a row that can't move. */
      pinnedLabel: string;
    };

export function AdminFieldCard({
  id,
  label,
  isRequired,
  controls,
  pinnedLabel,
  errors,
  isNew,
  onNewComplete,
  settings,
  onDelete,
  deleteBlocked,
  children,
}: {
  id: string;
  /** The row's name: the field's label, or a fallback while it has none. */
  label: string;
  isRequired: boolean;
  /** The field's errors once a save attempt revealed them; any outlines the card. */
  errors?: readonly TranslationKey[];
  isNew: boolean;
  onNewComplete: () => void;
  /** What the Settings popover holds; no Settings button without it. */
  settings?: ReactNode;
  /** No Delete button without it. */
  onDelete?: () => void;
  deleteBlocked?: FieldDeleteBlock;
  children: ReactNode;
} & AdminFieldCardPlacement) {
  const t = useTranslations();
  const itemRef = useRef<HTMLDivElement>(null);
  const deleteRef = useRef<HTMLButtonElement>(null);
  const [isExplainingBlock, setIsExplainingBlock] = useState(false);
  const settingsLabel = t('decisions.processAdmin.fieldSettingsFor', {
    field: label,
  });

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
      className={cn(
        'scroll-m-6 rounded-lg border not-last:border-b data-open:bg-muted',
        errors?.length && 'border-destructive not-last:border-destructive',
      )}
      render={(props, { open }) => (
        <div {...props}>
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
                <span className="sr-only">{pinnedLabel}</span>
              </span>
            )}
            <AccordionTrigger className="items-center gap-3 py-4 pe-4 hover:no-underline">
              <span className="flex min-w-0 flex-1 flex-col gap-1">
                <FieldRowLabel label={label} isRequired={isRequired} />
                {!open && errors?.length ? (
                  <span className="flex flex-col gap-1 font-sans text-base text-destructive">
                    {errors.map((error) => (
                      <span key={error}>
                        <span className="sr-only">, </span>
                        {t(error)}
                      </span>
                    ))}
                  </span>
                ) : null}
              </span>
            </AccordionTrigger>
          </div>
          <AccordionContent className="flex flex-col gap-3 ps-13 pe-4 pt-3 sm:pe-10">
            {children}
            {settings || onDelete ? (
              <>
                <Separator className="mt-4" />
                <div className="mt-1 flex items-center gap-3">
                  {settings ? (
                    <Popover>
                      <PopoverTrigger
                        render={
                          <Button
                            variant="outline"
                            size="sm"
                            className="bg-background"
                            aria-label={settingsLabel}
                          />
                        }
                      >
                        <LuSettings className="size-4" aria-hidden />
                        {t('decisions.processAdmin.fieldSettings')}
                      </PopoverTrigger>
                      <PopoverContent
                        side="bottom"
                        align="start"
                        aria-label={settingsLabel}
                        className="w-80"
                      >
                        <div className="flex flex-col gap-4">{settings}</div>
                      </PopoverContent>
                    </Popover>
                  ) : null}
                  {onDelete ? (
                    <Button
                      variant="destructive"
                      size="sm"
                      ref={deleteRef}
                      className="ms-auto"
                      aria-label={t('decisions.processAdmin.fieldDeleteFor', {
                        field: label,
                      })}
                      onClick={() =>
                        deleteBlocked ? setIsExplainingBlock(true) : onDelete()
                      }
                    >
                      <LuTrash2 className="size-4" aria-hidden />
                      {t('Delete')}
                    </Button>
                  ) : null}
                </div>
              </>
            ) : null}
            {deleteBlocked ? (
              <AlertDialog
                open={isExplainingBlock}
                onOpenChange={setIsExplainingBlock}
              >
                <AlertDialogContent finalFocus={deleteRef}>
                  <AlertDialogHeader>
                    <AlertDialogTitle>{deleteBlocked.title}</AlertDialogTitle>
                    <AlertDialogDescription>
                      {deleteBlocked.description}
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>{t('Close')}</AlertDialogCancel>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            ) : null}
          </AccordionContent>
        </div>
      )}
    />
  );
}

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
      <span className="flex size-6 shrink-0 items-center justify-center">
        <LuLock className="size-4 text-muted-foreground" aria-hidden />
      </span>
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
