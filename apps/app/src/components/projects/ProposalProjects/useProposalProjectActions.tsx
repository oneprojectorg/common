'use client';

import { useFeatureFlag } from '@/hooks/useFeatureFlag';
import { trpc } from '@op/api/client';
import type { ProposalProjects } from '@op/api/encoders';
import { Button } from '@op/sense/Button';
import type { ReactNode } from 'react';

import { usePathname, useRouter, useTranslations } from '@/lib/i18n';

import { ButtonLink } from '@/components/ButtonLink';
import { saveWizardOrigin } from '@/components/decisions/CreateProcessWizard/wizardProgress';

import { PROJECTS_FEATURE_FLAG } from '../featureFlag';
import { getNewProjectFromProposalPath, getProjectPath } from '../paths';

type ProposalProject = ProposalProjects['items'][number];

/**
 * The project action of each proposal on a page of results: Open project once
 * the proposal is a project, else Create project for a caller the server
 * allows. Nothing while the projects flag is off or the read has no answer.
 */
export const useProposalProjectActions = ({
  instanceId,
  proposalIds,
}: {
  instanceId: string;
  proposalIds: string[];
}): ((proposalId: string) => ReactNode) => {
  const isEnabled = useFeatureFlag(PROJECTS_FEATURE_FLAG);
  // Optional on the results page: a failed read leaves the cards without it.
  const { data } = trpc.projects.listByProposals.useQuery(
    { processInstanceId: instanceId, proposalIds },
    { enabled: isEnabled && proposalIds.length > 0 },
  );

  return (proposalId) => {
    if (!isEnabled || !data) {
      return null;
    }

    const project = data.items.find((item) => item.proposalId === proposalId);

    if (project) {
      return <OpenProposalProjectAction project={project} />;
    }

    return data.canCreateProjects ? (
      <CreateProjectFromProposalAction
        instanceId={instanceId}
        proposalId={proposalId}
      />
    ) : null;
  };
};

const OpenProposalProjectAction = ({
  project,
}: {
  project: ProposalProject;
}) => {
  const t = useTranslations('projects.fromProposal');

  return (
    <ButtonLink
      href={getProjectPath(project.slug)}
      variant="outline"
      size="sm"
      className="w-full"
      aria-label={t('openProjectLabel', { name: project.name })}
    >
      {t('openProjectAction')}
    </ButtonLink>
  );
};

const CreateProjectFromProposalAction = ({
  instanceId,
  proposalId,
}: {
  instanceId: string;
  proposalId: string;
}) => {
  const t = useTranslations('projects.fromProposal');
  const router = useRouter();
  const pathname = usePathname();

  return (
    <Button
      variant="outline"
      size="sm"
      className="w-full"
      onClick={() => {
        saveWizardOrigin(pathname);
        router.push(
          getNewProjectFromProposalPath({
            processInstanceId: instanceId,
            proposalId,
          }),
        );
      }}
    >
      {t('createProjectAction')}
    </Button>
  );
};
