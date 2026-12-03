'use client';

import { Button } from '@op/sense/Button';
import { Input } from '@op/sense/Input';
import { DragHandle, Sortable } from '@op/sense/Sortable';
import { Tooltip, TooltipContent, TooltipTrigger } from '@op/sense/Tooltip';
import { cn } from '@op/sense/lib/utils';
import { useEffect, useId, useRef, useState } from 'react';
import { LuGripVertical, LuPlus, LuX } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

interface Choice {
  id: string;
  value: string;
}

/** The answers a choice field offers, reordered by drag or keyboard. */
export function AdminChoicesEditor({
  initialChoices,
  minChoices,
  onChange,
}: {
  /** Read once: the rows keep their own ids so a drag can follow them. */
  initialChoices: string[];
  /** Below this a remove is blocked, with the reason given. */
  minChoices: number;
  onChange: (choices: string[]) => void;
}) {
  const t = useTranslations();
  const headingId = useId();
  const minimumHintId = useId();
  const listRef = useRef<HTMLDivElement>(null);
  const [focusLast, setFocusLast] = useState(false);
  const [choices, setChoices] = useState<Choice[]>(() =>
    initialChoices.map((value) => ({ id: crypto.randomUUID(), value })),
  );
  const isAtMinimum = choices.length <= minChoices;

  useEffect(() => {
    if (focusLast) {
      const inputs = listRef.current?.querySelectorAll<HTMLInputElement>(
        '[role="listitem"] input',
      );
      inputs?.[inputs.length - 1]?.focus();
      setFocusLast(false);
    }
  }, [focusLast]);

  const update = (next: Choice[]) => {
    setChoices(next);
    onChange(next.map((choice) => choice.value));
  };

  const add = () => {
    update([...choices, { id: crypto.randomUUID(), value: '' }]);
    setFocusLast(true);
  };

  const remove = (index: number) => {
    update(choices.filter((_, position) => position !== index));
    // Focus stays in the list: on the row that took the removed one's place.
    const inputs = listRef.current?.querySelectorAll<HTMLInputElement>('input');
    inputs?.[index === choices.length - 1 ? index - 1 : index + 1]?.focus();
  };

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-3">
      <h4 id={headingId} className="font-strong">
        {t('decisions.processAdmin.fieldChoices')}
      </h4>
      <span id={minimumHintId} className="sr-only">
        {t('decisions.processBuilder.optionsMinimumError')}
      </span>
      <div ref={listRef}>
        <Sortable
          items={choices}
          onChange={update}
          dragTrigger="handle"
          getItemLabel={(choice) =>
            choice.value || t('decisions.processBuilder.optionLabel')
          }
          renderDragPreview={([choice]) =>
            choice ? <ChoiceDragPreview value={choice.value} /> : null
          }
          className="gap-2"
          aria-label={t('decisions.processAdmin.fieldChoices')}
        >
          {(choice, controls) => {
            const index = choices.findIndex((item) => item.id === choice.id);
            const name = t('decisions.processBuilder.optionNumber', {
              number: index + 1,
            });
            return (
              <div className="flex items-center gap-2">
                <DragHandle
                  {...controls.dragHandleProps}
                  aria-label={t('decisions.processBuilder.dragOptionLabel')}
                />
                <Input
                  value={choice.value}
                  aria-label={name}
                  placeholder={name}
                  dir="auto"
                  className="min-w-0 flex-1 bg-background"
                  onChange={(event) =>
                    update(
                      choices.map((item) =>
                        item.id === choice.id
                          ? { ...item, value: event.target.value }
                          : item,
                      ),
                    )
                  }
                />
                <Tooltip disabled={!isAtMinimum}>
                  <TooltipTrigger
                    render={
                      // aria-disabled keeps the button focusable, so the reason reaches keyboard users too.
                      <Button
                        variant="outline"
                        size="icon"
                        aria-label={t(
                          'decisions.processAdmin.fieldRemoveChoice',
                          {
                            number: index + 1,
                          },
                        )}
                        aria-disabled={isAtMinimum || undefined}
                        aria-describedby={
                          isAtMinimum ? minimumHintId : undefined
                        }
                        className={cn(
                          'bg-background',
                          isAtMinimum && 'cursor-not-allowed opacity-50',
                        )}
                        onClick={() => {
                          if (!isAtMinimum) {
                            remove(index);
                          }
                        }}
                      >
                        <LuX className="size-4" aria-hidden />
                      </Button>
                    }
                  />
                  <TooltipContent>
                    {t('decisions.processBuilder.optionsMinimumError')}
                  </TooltipContent>
                </Tooltip>
              </div>
            );
          }}
        </Sortable>
      </div>
      <Button variant="link" size="inline" className="h-11 w-fit" onClick={add}>
        <LuPlus className="size-4" aria-hidden />
        {t('decisions.processBuilder.addOptionAction')}
      </Button>
    </section>
  );
}

function ChoiceDragPreview({ value }: { value: string }) {
  const t = useTranslations();

  return (
    <div className="flex items-center gap-2">
      <LuGripVertical className="size-4 text-muted-foreground" aria-hidden />
      <span className="grow rounded-lg border bg-background px-4 py-3 shadow-lg">
        {value || t('decisions.processBuilder.optionLabel')}
      </span>
    </div>
  );
}
