'use client';

import { getPublicUrl } from '@/utils';
import { APIErrorBoundary } from '@/utils/APIErrorBoundary';
import { useRequiredUser } from '@/utils/UserProvider';
import { isolateBidi } from '@/utils/isolateBidi';
import { trpc } from '@op/api/client';
import type { Project, ProjectProposalPrefill } from '@op/api/encoders';
import { logger } from '@op/logging/client';
import { Button } from '@op/sense/Button';
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@op/sense/Empty';
import { Skeleton } from '@op/sense/Skeleton';
import { toast } from '@op/sense/Toast';
import { useMutation } from '@tanstack/react-query';
import { useFormatter } from 'next-intl';
import { Fragment, type ReactNode, Suspense, useEffect, useRef } from 'react';
import { LuFolder } from 'react-icons/lu';

import { useRouter, useTranslations } from '@/lib/i18n';

import { formatBudget } from '@/components/decisions/BudgetDisplay';
import {
  clearWizardOrigin,
  takeWizardOrigin,
} from '@/components/decisions/CreateProcessWizard/wizardProgress';
import { getHttpStatus } from '@/components/decisions/DevelopProposals/getHttpStatus';

import { ProjectPhasesGroup } from '../ProjectPhases/ProjectPhasesGroup';
import { useNotBuiltYet } from '../notBuiltYet';
import { PROJECTS_PATH, getProjectPath } from '../paths';
import { CreateProjectWizard } from './CreateProjectWizard';
import type { ProjectSteward } from './ProjectStewardsField';
import type {
  CreateProjectValues,
  ProposalPrefill,
  WizardScreen,
} from './flow';
import {
  getDefaultStewardOrganization,
  getStewardOrganizations,
} from './getStewardOrganizations';
import {
  trackProjectCreateDetailsOpened,
  trackProjectCreateExited,
  trackProjectCreateStarted,
} from './projectAnalytics';
import { uploadProjectCover } from './uploadProjectCover';

const HTTP_STATUS_FORBIDDEN = 403;

/** The selected proposal a project is made from. */
export interface ProposalSource {
  processInstanceId: string;
  proposalId: string;
}

/** What the create sends; the cover and the asks follow once it exists. */
type CreateProjectInput = Omit<
  CreateProjectValues,
  'coverFile' | 'askedStewardProfileIds'
>;

export function CreateProjectFlow({
  proposalSource,
  stewardProfileId,
}: {
  /** Omit to start from scratch. */
  proposalSource?: ProposalSource;
  /** The organization a project from scratch starts with. Omit for the current profile. */
  stewardProfileId?: string;
}) {
  if (proposalSource) {
    return <CreateProjectFromProposalFlow source={proposalSource} />;
  }

  return <CreateProjectFromScratchFlow stewardProfileId={stewardProfileId} />;
}

function CreateProjectFromScratchFlow({
  stewardProfileId,
}: {
  stewardProfileId?: string;
}) {
  const { user } = useRequiredUser();
  const utils = trpc.useUtils();
  const stewards = getStewardOrganizations(user);
  // An organization the person may not create in falls back to the current profile.
  const defaultSteward = getDefaultStewardOrganization({
    stewards,
    currentProfileId: stewards.some(({ id }) => id === stewardProfileId)
      ? stewardProfileId
      : user.currentProfileId,
  });

  if (!defaultSteward) {
    return <NoStewardOrganization />;
  }

  return (
    <CreateProjectFlowForStewards
      stewards={stewards}
      defaultStewardProfileId={defaultSteward.id}
      createProject={(input) => utils.client.projects.create.mutate(input)}
    />
  );
}

function CreateProjectFromProposalFlow({ source }: { source: ProposalSource }) {
  return (
    <APIErrorBoundary
      fallbacks={{ default: () => <ProposalSourceUnavailable /> }}
    >
      <Suspense fallback={<Skeleton className="h-dvh w-full rounded-none" />}>
        <CreateProjectFromProposalFlowSuspense source={source} />
      </Suspense>
    </APIErrorBoundary>
  );
}

function CreateProjectFromProposalFlowSuspense({
  source,
}: {
  source: ProposalSource;
}) {
  const t = useTranslations('projects.fromProposal');
  const utils = trpc.useUtils();
  const { user } = useRequiredUser();
  const { processInstanceId, proposalId } = source;
  const [[prefill, proposalProjects]] = trpc.useSuspenseQueries((t) => [
    t.projects.getProposalPrefill({
      processInstanceId,
      proposalIds: [proposalId],
    }),
    t.projects.listByProposals({
      processInstanceId,
      proposalIds: [proposalId],
    }),
  ]);

  // The server lets a proposal be in several projects; this flow offers one.
  if (proposalProjects.items.length > 0) {
    return <ProposalSourceUnavailable />;
  }

  // A process a person runs has no organization to steward its projects, so
  // the person picks among the organizations they may create in.
  const processSteward = prefill.steward;
  const stewards: ProjectSteward[] = processSteward
    ? [
        {
          id: processSteward.id,
          name: processSteward.name,
          avatarUrl: getPublicUrl(processSteward.avatarImage?.name),
        },
      ]
    : getStewardOrganizations(user);
  const defaultSteward = getDefaultStewardOrganization({
    stewards,
    currentProfileId: user.currentProfileId,
  });

  if (!defaultSteward) {
    return <NoStewardOrganization />;
  }

  return (
    <CreateProjectFlowForStewards
      stewards={stewards}
      defaultStewardProfileId={defaultSteward.id}
      prefill={{
        name: prefill.name,
        description: prefill.description,
        location: prefill.location ?? null,
      }}
      title={prefill.name}
      detail={<ProposalDetailLine proposal={prefill.proposal} />}
      processName={prefill.process.name}
      stewardDescription={
        processSteward
          ? t('stewardRunsDescription', {
              process: isolateBidi(prefill.process.name),
            })
          : undefined
      }
      stewardsHint={processSteward ? t('stewardsHint') : undefined}
      followersDescription={
        prefill.followerCount > 0
          ? t('followersDescription', { count: prefill.followerCount })
          : undefined
      }
      processInstanceId={processInstanceId}
      createdDescription={t('createdDescription')}
      createProject={async ({ stewardProfileIds, ...input }) => {
        const { items } =
          await utils.client.projects.createFromProposals.mutate({
            processInstanceId,
            stewardProfileIds: processSteward ? undefined : stewardProfileIds,
            projects: [{ ...input, proposalIds: [proposalId] }],
          });
        const [project] = items;

        if (!project) {
          throw new Error('The create returned no project');
        }

        return project;
      }}
    />
  );
}

function CreateProjectFlowForStewards({
  stewards,
  defaultStewardProfileId,
  prefill,
  title,
  detail,
  processName,
  stewardDescription,
  stewardsHint,
  followersDescription,
  processInstanceId,
  createdDescription,
  createProject: createProjectRequest,
}: {
  stewards: ProjectSteward[];
  defaultStewardProfileId: string;
  /** The details of the selected proposal. Omit from scratch. */
  prefill?: ProposalPrefill;
  /** The top bar's title. Omit for "New project". */
  title?: string;
  /** The muted line under the top bar's title. Omit for none. */
  detail?: ReactNode;
  /** The process of the selected proposal. Omit from scratch. */
  processName?: string;
  /** The line under each steward. Omit for "Steward. Your organization." */
  stewardDescription?: string;
  /** Help under the stewards. Omit for none. */
  stewardsHint?: string;
  /** The sentence on who will follow the project. Omit for none. */
  followersDescription?: string;
  /** The process of the selected proposal. Omit from scratch. */
  processInstanceId?: string;
  /** The toast line after the create. Omit for the from-scratch line. */
  createdDescription?: string;
  createProject: (input: CreateProjectInput) => Promise<Project>;
}) {
  const tWizard = useTranslations('projects.createWizard');
  const format = useFormatter();
  const router = useRouter();
  const showNotBuiltYet = useNotBuiltYet();
  const utils = trpc.useUtils();
  const hasStarted = useRef(false);
  const isSubmitting = useRef(false);
  const hasExited = useRef(false);

  useEffect(() => {
    // Once per visit, also under Strict Mode's second effect run.
    if (hasStarted.current) {
      return;
    }

    hasStarted.current = true;
    trackProjectCreateStarted({
      source: prefill ? 'proposal' : 'scratch',
      processInstanceId,
    });
  }, [prefill, processInstanceId]);

  const createProject = useMutation({
    mutationFn: async ({
      coverFile,
      askedStewardProfileIds,
      ...input
    }: CreateProjectValues) => {
      // Creating needs the create bits in each steward, so the other
      // organizations are asked once the project exists.
      const project = await createProjectRequest(input);
      const [asked, isCoverSaved] = await Promise.all([
        askStewards({ projectId: project.id, askedStewardProfileIds }),
        saveCover({ profileId: project.profileId, coverFile }),
      ]);

      return { project, asked, isCoverSaved };
    },
    // Hook-level, so leaving the page mid-request still lands on the project.
    onSuccess: ({ project, asked, isCoverSaved }) => {
      clearWizardOrigin();
      // Not push: Back must not reopen the wizard.
      router.replace(getProjectPath(project.slug));
      const [steward] = project.stewards;
      let description: ReactNode;
      if (!isCoverSaved) {
        description = tWizard('coverNotSavedDescription');
      } else if (createdDescription) {
        description = createdDescription;
      } else if (steward) {
        description = tWizard.rich('createdDescription', {
          steward: steward.name,
          bdi: (chunks) => <bdi>{chunks}</bdi>,
        });
      }

      if (asked === null) {
        description = (
          <>
            {description} {tWizard('askNotSavedDescription')}
          </>
        );
      } else if (asked.length > 0) {
        description = (
          <>
            {description}{' '}
            {tWizard.rich('createdAskedDescription', {
              count: asked.length,
              names: format.list(asked),
              bdi: (chunks) => <bdi>{chunks}</bdi>,
            })}
          </>
        );
      }

      toast.success(tWizard('createdTitle'), { description });
    },
    onError: (error) => {
      logger.error('Failed to create a project', { error });
    },
  });

  /** The names of the organizations asked, or null when the ask failed. */
  const askStewards = async ({
    projectId,
    askedStewardProfileIds,
  }: {
    projectId: string;
    askedStewardProfileIds: string[];
  }): Promise<string[] | null> => {
    if (askedStewardProfileIds.length === 0) {
      return [];
    }

    // The project exists now, so a failed ask must not fail the create.
    try {
      const { stewards } = await utils.client.projects.addStewards.mutate({
        projectId,
        stewardProfileIds: askedStewardProfileIds,
      });

      return stewards
        .filter(({ id }) => askedStewardProfileIds.includes(id))
        .map(({ name }) => name);
    } catch (error) {
      logger.error('Failed to ask organizations to steward a new project', {
        error,
        projectId,
      });

      return null;
    }
  };

  const saveCover = async ({
    profileId,
    coverFile,
  }: {
    profileId: string;
    coverFile?: File;
  }): Promise<boolean> => {
    if (!coverFile) {
      return true;
    }

    // The project exists now, so a failed photo must not fail the create.
    try {
      await uploadProjectCover({
        client: utils.client,
        profileId,
        file: coverFile,
      });

      return true;
    } catch (error) {
      logger.error('Failed to save the cover photo of a new project', {
        error,
        profileId,
      });

      return false;
    }
  };

  const submit = (values: CreateProjectValues) => {
    if (isSubmitting.current) {
      return;
    }

    isSubmitting.current = true;

    // Per-call, so it runs only while this screen is still mounted.
    createProject.mutate(values, {
      onError: (error) => {
        isSubmitting.current = false;
        toast.error(getCreateErrorMessage(getHttpStatus(error)));
      },
    });
  };

  const getCreateErrorMessage = (status: number | undefined) => {
    if (status === HTTP_STATUS_FORBIDDEN) {
      return tWizard('createForbiddenError');
    }

    return tWizard('createError');
  };

  const exit = (screen: WizardScreen) => {
    // Exit and Escape can both fire before the route changes.
    if (hasExited.current) {
      return;
    }

    hasExited.current = true;
    trackProjectCreateExited({ step: screen });
    router.push(takeWizardOrigin() ?? PROJECTS_PATH);
  };

  return (
    <CreateProjectWizard
      stewards={stewards}
      defaultStewardProfileId={defaultStewardProfileId}
      prefill={prefill}
      title={title}
      detail={detail}
      phasesGroup={
        processInstanceId && processName ? (
          <ProjectPhasesGroup
            processInstanceId={processInstanceId}
            processName={processName}
          />
        ) : undefined
      }
      stewardDescription={stewardDescription}
      stewardsHint={stewardsHint}
      followersDescription={followersDescription}
      onSubmit={submit}
      onExit={exit}
      onOpenDetails={() =>
        trackProjectCreateDetailsOpened({ processInstanceId })
      }
      onNotBuilt={showNotBuiltYet}
      isSubmitting={createProject.isPending || createProject.isSuccess}
    />
  );
}

/**
 * The proposal's amount, categories, votes and submitter, as the results page
 * shows them. A part with no data is left out with its separator.
 */
function ProposalDetailLine({
  proposal,
}: {
  proposal: ProjectProposalPrefill['proposal'];
}) {
  const t = useTranslations('projects.fromProposal');
  const format = useFormatter();
  const amount = proposal.budget ? formatBudget(proposal.budget) : null;
  const parts: Array<{ key: string; content: ReactNode }> = [];

  if (amount) {
    parts.push({ key: 'amount', content: amount });
  }

  if (proposal.categories.length > 0) {
    parts.push({
      key: 'categories',
      content: <bdi>{format.list(proposal.categories)}</bdi>,
    });
  }

  if (proposal.voteCount != null) {
    parts.push({
      key: 'votes',
      content: t('voteCount', { count: proposal.voteCount }),
    });
  }

  if (proposal.submittedBy) {
    parts.push({
      key: 'submittedBy',
      content: t.rich('submittedBy', {
        name: proposal.submittedBy.name,
        bdi: (chunks) => <bdi>{chunks}</bdi>,
      }),
    });
  }

  if (parts.length === 0) {
    return null;
  }

  return parts.map(({ key, content }, index) => (
    <Fragment key={key}>
      {index > 0 ? ' · ' : null}
      {content}
    </Fragment>
  ));
}

function NoStewardOrganization() {
  const t = useTranslations('projects.createWizard');
  const router = useRouter();

  return (
    <div className="flex min-h-dvh items-center justify-center bg-muted px-4">
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <LuFolder aria-hidden />
          </EmptyMedia>
          <EmptyTitle render={<h1 />}>{t('noStewardTitle')}</EmptyTitle>
          <EmptyDescription>{t('noStewardDescription')}</EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Button
            variant="outline"
            onClick={() => router.push(takeWizardOrigin() ?? PROJECTS_PATH)}
          >
            {t('noStewardExitAction')}
          </Button>
        </EmptyContent>
      </Empty>
    </div>
  );
}

function ProposalSourceUnavailable() {
  const t = useTranslations('projects.fromProposal');
  const router = useRouter();

  return (
    <div className="flex min-h-dvh items-center justify-center bg-muted px-4">
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <LuFolder aria-hidden />
          </EmptyMedia>
          <EmptyTitle render={<h1 />}>{t('unavailableTitle')}</EmptyTitle>
          <EmptyDescription>{t('unavailableDescription')}</EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Button
            variant="outline"
            onClick={() => router.push(takeWizardOrigin() ?? PROJECTS_PATH)}
          >
            {t('unavailableExitAction')}
          </Button>
        </EmptyContent>
      </Empty>
    </div>
  );
}
