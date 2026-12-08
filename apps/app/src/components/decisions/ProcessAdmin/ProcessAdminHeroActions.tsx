'use client';

import type { ProcessInstance } from '@op/api/encoders';
import { Button } from '@op/sense/Button';
import { Spinner } from '@op/sense/Spinner';

import { useTranslations } from '@/lib/i18n';

import { ButtonLink } from '@/components/ButtonLink';

import { useCreateProposal } from '../useCreateProposal';

/** The open process's calls to action: its proposals, and a new one when the current phase takes them. */
export function ProcessAdminHeroActions({
  slug,
  instance,
}: {
  slug: string;
  instance: ProcessInstance;
}) {
  const t = useTranslations('decisions');
  const currentPhase = instance.instanceData.phases?.find(
    (phase) => phase.phaseId === instance.currentStateId,
  );
  const canSubmitProposal =
    currentPhase?.rules?.proposals?.submit === true &&
    instance.access?.submitProposals === true;

  return (
    <div className="mt-8 flex w-full flex-col gap-4 md:flex-row md:justify-center">
      <ButtonLink href={`/decisions/${slug}/current`} variant="outline">
        {t('browseProposalsAction')}
      </ButtonLink>
      {canSubmitProposal ? (
        <StartProposalButton slug={slug} instanceId={instance.id} />
      ) : null}
    </div>
  );
}

function StartProposalButton({
  slug,
  instanceId,
}: {
  slug: string;
  instanceId: string;
}) {
  const t = useTranslations('decisions');
  const { createProposal, isCreating, isReady } = useCreateProposal({
    instanceId,
    navigateTo: (proposal) =>
      `/decisions/${slug}/proposal/${proposal.profileId}/edit`,
    canSubmitProposal: true,
  });

  return (
    <Button disabled={!isReady || isCreating} onClick={createProposal}>
      {isCreating ? <Spinner /> : null}
      {t('startProposalAction')}
    </Button>
  );
}
