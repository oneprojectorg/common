'use client';

import type { DecisionPhase, ProcessInstance } from '@op/api/encoders';
import { getInstanceProcessNoun } from '@op/common/client';
import { Button } from '@op/sense/Button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@op/sense/DropdownMenu';
import { toast } from '@op/sense/Toast';
import { Tooltip, TooltipContent, TooltipTrigger } from '@op/sense/Tooltip';
import { cn } from '@op/sense/lib/utils';
import { type RefObject, useState } from 'react';
import { LuClock, LuPlus } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import { DevelopComingSoonDialog } from '../DevelopComingSoonDialog';
import {
  DEVELOP_PLACEHOLDER_ID,
  getAddablePhaseKinds,
  getAddedPhaseIndex,
  getNewPhaseIndex,
  getPhaseKindRules,
  isPhaseKindBlocked,
} from './adminPhaseKind';
import type { ProcessAdminStatus } from './processAdminStatus';
import type { useCreatePhase } from './useCreatePhase';
import type { useSaveInstance } from './useSaveInstance';

export function ProcessAdminAddPhaseMenu({
  instance,
  phases,
  status,
  currentStateId,
  createPhase,
  saveInstance,
  hasDevelopPlaceholder,
  triggerRef,
  onAdd,
  onAdded,
}: {
  instance: Pick<ProcessInstance, 'id' | 'instanceData'>;
  phases: DecisionPhase[];
  status: ProcessAdminStatus;
  currentStateId: string | null | undefined;
  createPhase: ReturnType<typeof useCreatePhase>;
  saveInstance: ReturnType<typeof useSaveInstance>;
  hasDevelopPlaceholder: boolean;
  /** The "Add a phase" button; the develop dialog returns focus to it. */
  triggerRef: RefObject<HTMLButtonElement | null>;
  onAdd: () => void;
  /** Called with the new phase's stored id, or `DEVELOP_PLACEHOLDER_ID`, once it is saved. */
  onAdded?: (id: string) => void;
}) {
  const t = useTranslations('decisions.processAdmin');
  const tDecisions = useTranslations('decisions');
  const addable = getAddablePhaseKinds(phases);
  const isEmpty = phases.length === 0;
  // The slot a new phase takes; the placeholder goes in front of the phase there.
  const placeholderAnchor = phases[getNewPhaseIndex(phases)]?.phaseId;
  const [isComingSoonOpen, setIsComingSoonOpen] = useState(false);

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          ref={triggerRef}
          render={
            <Button
              variant={isEmpty ? 'default' : 'link'}
              className={cn(
                isEmpty ? 'w-full' : 'w-fit',
                'aria-disabled:opacity-80',
              )}
              loading={createPhase.isPending || saveInstance.isPending}
              focusableWhenDisabled
              aria-label={t('addPhaseAction')}
            />
          }
        >
          <LuPlus data-icon="inline-start" className="size-4" aria-hidden />
          {t('addPhaseAction')}
        </DropdownMenuTrigger>
        <DropdownMenuContent align={isEmpty ? 'center' : 'start'}>
          {addable.map((kind) => {
            const label = t(`addPhaseKind${kind}`);

            // Develop phases are coming soon: the entry adds the placeholder, never a phase.
            if (kind === 'Develop') {
              const placeholderBeforePhaseId = hasDevelopPlaceholder
                ? undefined
                : placeholderAnchor;
              const isPlaceholderBlocked =
                placeholderBeforePhaseId !== undefined &&
                isPhaseKindBlocked(phases, kind);

              return (
                <DropdownMenuItem
                  key={kind}
                  disabled={isPlaceholderBlocked}
                  className={isPlaceholderBlocked ? 'items-start' : undefined}
                  onClick={() => {
                    if (placeholderBeforePhaseId === undefined) {
                      setIsComingSoonOpen(true);
                      return;
                    }
                    onAdd();
                    saveInstance.mutate(
                      {
                        instanceId: instance.id,
                        developPlaceholder: {
                          beforePhaseId: placeholderBeforePhaseId,
                        },
                      },
                      {
                        onSuccess: () => {
                          toast.success(
                            tDecisions('developPlaceholderAddedSuccess'),
                            {
                              description: tDecisions(
                                'developPlaceholderAddedDescription',
                              ),
                            },
                          );
                          onAdded?.(DEVELOP_PLACEHOLDER_ID);
                        },
                      },
                    );
                  }}
                >
                  <span className="flex flex-col">
                    {label}
                    {isPlaceholderBlocked ? (
                      <span className="text-sm">
                        {t('addPhaseNeedsCollect', {
                          kind: t('addPhaseKindCollect'),
                        })}
                      </span>
                    ) : null}
                  </span>
                  <ComingSoonIcon
                    label={tDecisions('developPlaceholderComingSoonLabel')}
                  />
                </DropdownMenuItem>
              );
            }

            const isBlocked = isPhaseKindBlocked(phases, kind);

            return (
              <DropdownMenuItem
                key={kind}
                disabled={isBlocked}
                className={isBlocked ? 'items-start' : undefined}
                onClick={() => {
                  onAdd();
                  // Named after the menu item; the admin renames it in its editor.
                  createPhase.mutate(
                    {
                      instanceId: instance.id,
                      name: label,
                      sortOrder: getAddedPhaseIndex({
                        phases,
                        kind,
                        status,
                        currentStateId,
                      }),
                      data: { rules: getPhaseKindRules(kind) },
                      proposalTitleLabel: t('titleFieldDefault', {
                        noun: getInstanceProcessNoun(instance.instanceData),
                      }),
                    },
                    { onSuccess: (phase) => onAdded?.(phase.id) },
                  );
                }}
              >
                <span className="flex flex-col">
                  {label}
                  {isBlocked ? (
                    <span className="text-sm">
                      {t('addPhaseNeedsCollect', {
                        kind: t('addPhaseKindCollect'),
                      })}
                    </span>
                  ) : null}
                </span>
              </DropdownMenuItem>
            );
          })}
        </DropdownMenuContent>
      </DropdownMenu>
      <DevelopComingSoonDialog
        open={isComingSoonOpen}
        onOpenChange={setIsComingSoonOpen}
        instance={instance}
        finalFocus={triggerRef}
      />
    </>
  );
}

/**
 * Marks the Develop entry as coming soon. The tooltip shows on hover; the
 * visually hidden copy carries the same words into the item's accessible name,
 * since a closed tooltip isn't in the DOM.
 */
function ComingSoonIcon({ label }: { label: string }) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          // A disabled item turns pointer events off; the tooltip still needs hover.
          <span className="pointer-events-auto flex size-5 items-center justify-center rounded bg-accent text-accent-foreground ring-1 ring-primary/10 ring-inset" />
        }
      >
        <LuClock className="size-3" aria-hidden />
        <span className="sr-only">{label}</span>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}
