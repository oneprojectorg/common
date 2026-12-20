'use client';

import { Button } from '@op/sense/Button';
import { FooterBar } from '@op/sense/FooterBar';
import { useState } from 'react';
import { LuCircleCheck } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import { ProposalProjectsSetup } from './ProposalProjectsSetup';
import {
  type ProposalProjectsMode,
  trackProposalProjectsAllSelected,
  trackProposalProjectsSetupOpened,
} from './proposalProjectsAnalytics';
import type { ProjectSourceProposal } from './proposalRows';

/**
 * The bar fixed to the bottom of the results page: how many picked proposals
 * become projects, Select all or Clear, and the actions that open the setup.
 */
export function ProposalProjectsBar({
  instanceId,
  selectableProposals,
  selectedProposals,
  onSelectAll,
  onClear,
}: {
  instanceId: string;
  /** The proposals on the page that can become projects. */
  selectableProposals: ProjectSourceProposal[];
  selectedProposals: ProjectSourceProposal[];
  onSelectAll: () => void;
  onClear: () => void;
}) {
  const t = useTranslations('projects.bulkCreate');
  const tShared = useTranslations();
  const [mode, setMode] = useState<ProposalProjectsMode | null>(null);
  const selectedCount = selectedProposals.length;
  const isAllSelected = selectedCount === selectableProposals.length;

  const openSetup = (nextMode: ProposalProjectsMode) => {
    setMode(nextMode);
    trackProposalProjectsSetupOpened({
      processInstanceId: instanceId,
      proposalCount: selectedCount,
      mode: nextMode,
    });
  };

  return (
    <>
      {/* Room for the bar, so it does not cover the last cards. */}
      <div aria-hidden className="h-36" />
      <FooterBar
        position="fixed"
        role="region"
        aria-label={t('barLabel')}
        className="pb-safe bg-muted/95 *:px-4 *:py-2.5 md:*:px-8"
      >
        <div className="mx-auto flex min-h-11 w-full max-w-page flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-2 text-base">
            <LuCircleCheck
              aria-hidden
              className="size-4 shrink-0 text-muted-foreground"
            />
            <span aria-live="polite">
              {t('selectedCount', { count: selectedCount })}
            </span>
            {isAllSelected ? (
              <Button variant="link" className="-ms-2" onClick={onClear}>
                {tShared('Clear')}
              </Button>
            ) : (
              <Button
                variant="link"
                className="-ms-2"
                onClick={() => {
                  onSelectAll();
                  trackProposalProjectsAllSelected({
                    processInstanceId: instanceId,
                    proposalCount: selectableProposals.length,
                  });
                }}
              >
                {t('selectAllAction', { count: selectableProposals.length })}
              </Button>
            )}
          </div>
          <div className="flex gap-2 max-md:basis-full max-md:*:flex-auto">
            {selectedCount >= 2 ? (
              <Button variant="outline" onClick={() => openSetup('combined')}>
                {t('combineAction')}
              </Button>
            ) : null}
            <Button
              disabled={selectedCount === 0}
              onClick={() => openSetup('separate')}
            >
              {t('createAction', { count: selectedCount })}
            </Button>
          </div>
        </div>
      </FooterBar>
      {mode ? (
        <ProposalProjectsSetup
          instanceId={instanceId}
          mode={mode}
          proposals={selectedProposals}
          onClose={() => setMode(null)}
          onCreated={onClear}
        />
      ) : null}
    </>
  );
}
