'use client';

import { useFeatureFlag } from '@/hooks/useFeatureFlag';
import { trpc } from '@op/api/client';
import type { ProposalProjects } from '@op/api/encoders';
import { Button } from '@op/sense/Button';
import { Checkbox } from '@op/sense/Checkbox';
import { type ReactNode, useState } from 'react';

import { usePathname, useRouter, useTranslations } from '@/lib/i18n';

import { ButtonLink } from '@/components/ButtonLink';
import { saveWizardOrigin } from '@/components/decisions/CreateProcessWizard/wizardProgress';

import { ProjectStatusLabel } from '../ProjectsList/ProjectStatusLabel';
import { PROJECTS_FEATURE_FLAG } from '../featureFlag';
import { getNewProjectFromProposalPath, getProjectPath } from '../paths';
import { ProposalProjectsBar } from './ProposalProjectsBar';
import { type ProjectSourceProposal, getProposalTitle } from './proposalRows';

type ProposalProject = ProposalProjects['items'][number];

/** What the results page shows of the projects of its proposals. */
interface ProposalProjectActions {
  /** The card's action: the project's status and Open project, or Create project for a creator. */
  getAction: (proposalId: string) => ReactNode;
  /** The card's select control, on a proposal that can become a project. */
  getSelectControl: (proposal: ProjectSourceProposal) => ReactNode;
  isSelected: (proposalId: string) => boolean;
  /** The bar at the bottom of the page, for a caller who may create. */
  bar: ReactNode;
}

/**
 * The project actions of a page of results. A proposal in a project offers
 * Open project, the newest when it is in several. A caller the server allows
 * can pick the other proposals and make projects from them. Nothing while the
 * projects flag is off or the read has no answer.
 */
export const useProposalProjectActions = ({
  instanceId,
  proposals,
}: {
  instanceId: string;
  proposals: ProjectSourceProposal[];
}): ProposalProjectActions => {
  const t = useTranslations('projects.bulkCreate');
  const tDecisions = useTranslations('decisions.proposals');
  const isEnabled = useFeatureFlag(PROJECTS_FEATURE_FLAG);
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  // Optional on the results page: a failed read leaves the cards without it.
  const { data } = trpc.projects.listByProposals.useQuery(
    {
      processInstanceId: instanceId,
      proposalIds: proposals.map(({ id }) => id),
    },
    { enabled: isEnabled && proposals.length > 0 },
  );

  if (!isEnabled || !data) {
    return {
      getAction: () => null,
      getSelectControl: () => null,
      isSelected: () => false,
      bar: null,
    };
  }

  // Newest first from the server, so the first one per proposal is the newest.
  const getProject = (proposalId: string) =>
    data.items.find((item) => item.proposalId === proposalId);
  // One project per proposal is a limit of these screens; the server has none.
  const selectableProposals = data.canCreateProjects
    ? proposals.filter(({ id }) => !getProject(id))
    : [];
  const selectedProposals = selectableProposals.filter(({ id }) =>
    selectedIds.has(id),
  );

  const toggle = (proposalId: string, isChecked: boolean) =>
    setSelectedIds((current) => {
      const next = new Set(current);

      if (isChecked) {
        next.add(proposalId);
      } else {
        next.delete(proposalId);
      }

      return next;
    });

  return {
    getAction: (proposalId) => {
      const project = getProject(proposalId);

      if (project) {
        return <OpenProposalProjectAction project={project} />;
      }

      return data.canCreateProjects ? (
        <CreateProjectFromProposalAction
          instanceId={instanceId}
          proposalId={proposalId}
        />
      ) : null;
    },
    getSelectControl: (proposal) => {
      if (!selectableProposals.some(({ id }) => id === proposal.id)) {
        return null;
      }

      return (
        <Checkbox
          checked={selectedIds.has(proposal.id)}
          onCheckedChange={(isChecked) => toggle(proposal.id, isChecked)}
          aria-label={t('selectProposalLabel', {
            title: getProposalTitle({
              proposal,
              untitled: tDecisions('untitledProposal'),
            }),
          })}
          className="size-6 rounded-full"
        />
      );
    },
    isSelected: (proposalId) =>
      selectedProposals.some(({ id }) => id === proposalId),
    bar:
      selectableProposals.length > 0 ? (
        <ProposalProjectsBar
          instanceId={instanceId}
          selectableProposals={selectableProposals}
          selectedProposals={selectedProposals}
          onSelectAll={() =>
            setSelectedIds(new Set(selectableProposals.map(({ id }) => id)))
          }
          onClear={() => setSelectedIds(new Set())}
        />
      ) : null,
  };
};

const OpenProposalProjectAction = ({
  project,
}: {
  project: ProposalProject;
}) => {
  const t = useTranslations('projects.fromProposal');

  return (
    <div className="flex min-w-0 items-center justify-between gap-3">
      <ProjectStatusLabel status={project.status} onHold={project.onHold} />
      <ButtonLink
        href={getProjectPath(project.slug)}
        variant="outline"
        aria-label={t('openProjectLabel', { name: project.name })}
      >
        {t('openProjectAction')}
      </ButtonLink>
    </div>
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
      className="w-full"
      onClick={() => {
        saveWizardOrigin(`${pathname}${window.location.search}`);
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
