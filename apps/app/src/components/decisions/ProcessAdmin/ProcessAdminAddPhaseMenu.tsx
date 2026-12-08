'use client';

import type { DecisionPhase, ProcessInstance } from '@op/api/encoders';
import { Button } from '@op/sense/Button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@op/sense/DropdownMenu';
import { cn } from '@op/sense/lib/utils';
import { useRef, useState } from 'react';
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

export function ProcessAdminAddPhaseMenu({
  instance,
  phases,
  createPhase,
  onAdd,
}: {
  instance: Pick<ProcessInstance, 'id'>;
  phases: DecisionPhase[];
  createPhase: ReturnType<typeof useCreatePhase>;
  onAdd: () => void;
}) {
  const t = useTranslations('decisions.processAdmin');
  const addable = getAddablePhaseKinds(phases);
  const isEmpty = phases.length === 0;
  const [isComingSoonOpen, setIsComingSoonOpen] = useState(false);
  // The menu item that opens the dialog unmounts with the menu.
  const triggerRef = useRef<HTMLButtonElement>(null);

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
              loading={createPhase.isPending}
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
            const isBlocked = isPhaseKindBlocked(phases, kind);
            const label = t(`addPhaseKind${kind}`);

            if (kind === 'Develop') {
              return (
                <DropdownMenuItem
                  key={kind}
                  className="justify-between gap-3"
                  onClick={() => setIsComingSoonOpen(true)}
                >
                  {label}
                  <DevelopPlaceholderBadge isSkipped={false} />
                </DropdownMenuItem>
              );
            }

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
