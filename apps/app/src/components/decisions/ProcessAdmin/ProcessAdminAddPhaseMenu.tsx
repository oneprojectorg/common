'use client';

import type { DecisionPhase } from '@op/api/encoders';
import { Button } from '@op/sense/Button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@op/sense/DropdownMenu';
import { cn } from '@op/sense/lib/utils';
import { LuPlus } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import {
  getAddablePhaseKinds,
  getNewPhaseIndex,
  getPhaseKindRules,
  isPhaseKindBlocked,
} from './adminPhaseKind';
import type { useCreatePhase } from './useCreatePhase';

export function ProcessAdminAddPhaseMenu({
  instanceId,
  phases,
  createPhase,
  onAdd,
}: {
  instanceId: string;
  phases: DecisionPhase[];
  createPhase: ReturnType<typeof useCreatePhase>;
  onAdd: () => void;
}) {
  const t = useTranslations('decisions.processAdmin');
  const addable = getAddablePhaseKinds(phases);
  const isEmpty = phases.length === 0;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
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

          return (
            <DropdownMenuItem
              key={kind}
              disabled={isBlocked}
              className={isBlocked ? 'items-start' : undefined}
              onClick={() => {
                onAdd();
                createPhase.mutate({
                  instanceId,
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
  );
}
