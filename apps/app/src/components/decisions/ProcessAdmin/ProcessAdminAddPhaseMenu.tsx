'use client';

import type { DecisionPhase, ProcessInstance } from '@op/api/encoders';
import { Button } from '@op/sense/Button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@op/sense/DropdownMenu';
import { toast } from '@op/sense/Toast';
import { cn } from '@op/sense/lib/utils';
import { type RefObject, useState } from 'react';
import { LuPlus } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import { DevelopComingSoonDialog } from '../DevelopComingSoonDialog';
import { DevelopPlaceholderBadge } from '../DevelopPlaceholderPhaseCard';
import {
  getAddablePhaseKinds,
  getNewPhaseIndex,
  getPhaseKindRules,
  isPhaseKindBlocked,
} from './adminPhaseKind';
import type { useCreatePhase } from './useCreatePhase';
import type { useSaveInstance } from './useSaveInstance';

export function ProcessAdminAddPhaseMenu({
  instance,
  phases,
  createPhase,
  saveInstance,
  hasDevelopPlaceholder,
  triggerRef,
  onAdd,
}: {
  instance: Pick<ProcessInstance, 'id'>;
  phases: DecisionPhase[];
  createPhase: ReturnType<typeof useCreatePhase>;
  saveInstance: ReturnType<typeof useSaveInstance>;
  hasDevelopPlaceholder: boolean;
  /** The "Add a phase" button; the develop dialog returns focus to it. */
  triggerRef: RefObject<HTMLButtonElement | null>;
  onAdd: () => void;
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
                  className={cn(
                    'justify-between gap-3',
                    isPlaceholderBlocked && 'items-start',
                  )}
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
                        onSuccess: () =>
                          toast.success(
                            tDecisions('developPlaceholderAddedSuccess'),
                            {
                              description: tDecisions(
                                'developPlaceholderAddedDescription',
                              ),
                            },
                          ),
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
                  <DevelopPlaceholderBadge isSkipped={false} />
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
                  createPhase.mutate({
                    instanceId: instance.id,
                    name: label,
                    sortOrder: getNewPhaseIndex(phases),
                    data: { rules: getPhaseKindRules(kind) },
                  });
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
