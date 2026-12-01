'use client';

import { trpc } from '@op/api/client';
import type { DecisionPhase } from '@op/api/encoders';
import { logger } from '@op/logging/client';
import { Button } from '@op/sense/Button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@op/sense/DropdownMenu';
import { toast } from '@op/sense/Toast';
import { LuPlus } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import {
  getAddablePhaseKinds,
  getNewPhaseIndex,
  getPhaseKindRules,
  isPhaseKindBlocked,
} from './adminPhaseKind';

/** Appends a phase of the picked kind: a filled button on an empty rail, a link under the list otherwise. */
export function ProcessAdminAddPhaseMenu({
  instanceId,
  phases,
  createPhase,
}: {
  instanceId: string;
  phases: DecisionPhase[];
  createPhase: ReturnType<typeof useCreatePhase>;
}) {
  const t = useTranslations('decisions.processAdmin');
  const addable = getAddablePhaseKinds(phases);

  if (addable.length === 0) {
    return null;
  }

  const isEmpty = phases.length === 0;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant={isEmpty ? 'default' : 'link'}
            className={isEmpty ? 'w-full' : 'w-fit'}
            loading={createPhase.isPending}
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
              onClick={() =>
                createPhase.mutate({
                  instanceId,
                  name: label,
                  sortOrder: getNewPhaseIndex(phases),
                  data: { rules: getPhaseKindRules(kind) },
                })
              }
            >
              <span className="flex flex-col">
                {label}
                {isBlocked ? (
                  <span className="text-sm">{t('addPhaseNeedsCollect')}</span>
                ) : null}
              </span>
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Lives in the rail, which stays mounted, so closing and reopening Edit cannot pick again before the add lands. */
export function useCreatePhase(slug: string) {
  const t = useTranslations('decisions.processAdmin');
  const utils = trpc.useUtils();

  return trpc.decision.createPhase.useMutation({
    scope: { id: `process-admin-save:${slug}` },
    onSuccess: async () => {
      toast.success(t('phaseAdded'));
      await utils.decision.getDecisionBySlug.invalidate({ slug });
    },
    onError: (error) => {
      logger.error('Phase create failed', { error });
      toast.error(t('saveError'));
    },
  });
}
