'use client';

import { APIErrorBoundary } from '@/utils/APIErrorBoundary';
import { useRequiredUser } from '@/utils/UserProvider';
import { isolateBidi } from '@/utils/isolateBidi';
import { trpc } from '@op/api/client';
import type { Project } from '@op/api/encoders';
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
import {
  type ReactNode,
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import { LuFolder } from 'react-icons/lu';

import { useRouter, useTranslations } from '@/lib/i18n';

import {
  clearWizardOrigin,
  takeWizardOrigin,
} from '@/components/decisions/CreateProcessWizard/wizardProgress';
import { getHttpStatus } from '@/components/decisions/DevelopProposals/getHttpStatus';

import { ProjectPhasesGroup } from '../ProjectPhases/ProjectPhasesGroup';
import { useNotBuiltYet } from '../notBuiltYet';
import { PROJECTS_PATH, getProjectPath } from '../paths';
import { CreateProjectWizard, type ProposalStep } from './CreateProjectWizard';
import type { ProjectSteward } from './ProjectStewardsField';
import { ProposalDetailLine } from './ProposalDetailLine';
import { ProposalPickerStep } from './ProposalPickerStep';
import type {
  CreateProjectValues,
  ProjectSource,
  ProposalPrefill,
  WizardScreen,
} from './flow';
import {
  getDefaultStewardOrganization,
  getProjectSteward,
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

/** What the create sends; the cover follows once it exists. */
type CreateProjectInput = Omit<CreateProjectValues, 'coverFile'>;

/** The new project, and the names of the organizations asked, or null when the ask failed. */
type CreatedProject = { project: Project; asked: string[] | null };

/** Records that the person started a project, once per visit. */
type TrackStart = (start: {
  source: ProjectSource;
  processInstanceId?: string;
}) => void;

export function CreateProjectFlow({
  proposalSource,
  stewardProfileId,
}: {
  /** Omit to start on the source step. */
  proposalSource?: ProposalSource;
  /** The organization a project from scratch starts with. Omit for the current profile. */
  stewardProfileId?: string;
}) {
  // A proposal picked on the "Which proposal?" step opens in the same flow as
  // one opened from the results page; Back returns to the pick.
  const [pickedProposal, setPickedProposal] = useState<ProposalSource | null>(
    null,
  );
  const [isPickedProposalOpen, setIsPickedProposalOpen] = useState(false);
  const hasTrackedStart = useRef(false);

  const trackStart = useCallback<TrackStart>((start) => {
    if (hasTrackedStart.current) {
      return;
    }

    hasTrackedStart.current = true;
    trackProjectCreateStarted(start);
  }, []);

  if (proposalSource) {
    return (
      <CreateProjectFromProposalFlow
        source={proposalSource}
        onStart={trackStart}
      />
    );
  }

  if (pickedProposal && isPickedProposalOpen) {
    return (
      <CreateProjectFromProposalFlow
        source={pickedProposal}
        onStart={trackStart}
        onBackToProposals={() => setIsPickedProposalOpen(false)}
      />
    );
  }

  return (
    <CreateProjectFromScratchFlow
      stewardProfileId={stewardProfileId}
      pickedProposal={pickedProposal}
      onPickProposal={setPickedProposal}
      onOpenPickedProposal={() => setIsPickedProposalOpen(true)}
      onStart={trackStart}
    />
  );
}

function CreateProjectFromScratchFlow({
  stewardProfileId,
  pickedProposal,
  onPickProposal,
  onOpenPickedProposal,
  onStart,
}: {
  stewardProfileId?: string;
  pickedProposal: ProposalSource | null;
  onPickProposal: (proposal: ProposalSource | null) => void;
  onOpenPickedProposal: () => void;
  onStart: TrackStart;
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
      createProject={async ({ askedStewardProfileIds, ...input }) => {
        const project = await utils.client.projects.create.mutate(input);

        // Creating needs the create bits in each steward, so the other
        // organizations are asked once the project exists.
        return {
          project,
          asked: await askStewards({
            projectId: project.id,
            askedStewardProfileIds,
            addStewards: utils.client.projects.addStewards.mutate,
          }),
        };
      }}
      onSourceSubmit={(source) => {
        if (source === 'scratch') {
          onStart({ source });
        }
      }}
      proposalStep={{
        content: (
          <ProposalPickerStep
            pickedProposal={pickedProposal}
            onPick={onPickProposal}
          />
        ),
        isAnswered: pickedProposal !== null,
        onContinue: onOpenPickedProposal,
        onUnpick: () => onPickProposal(null),
      }}
    />
  );
}

function CreateProjectFromProposalFlow({
  source,
  onStart,
  onBackToProposals,
}: {
  source: ProposalSource;
  onStart: TrackStart;
  /** Back from the details to the "Which proposal?" step. Omit when the wizard opened on the proposal. */
  onBackToProposals?: () => void;
}) {
  return (
    <APIErrorBoundary
      fallbacks={{ default: () => <ProposalSourceUnavailable /> }}
    >
      <Suspense fallback={<Skeleton className="h-dvh w-full rounded-none" />}>
        <CreateProjectFromProposalFlowSuspense
          source={source}
          onStart={onStart}
          onBackToProposals={onBackToProposals}
        />
      </Suspense>
    </APIErrorBoundary>
  );
}

function CreateProjectFromProposalFlowSuspense({
  source,
  onStart,
  onBackToProposals,
}: {
  source: ProposalSource;
  onStart: TrackStart;
  onBackToProposals?: () => void;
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
    ? [getProjectSteward(processSteward)]
    : getStewardOrganizations(user);
  const defaultSteward = getDefaultStewardOrganization({
    stewards,
    currentProfileId: user.currentProfileId,
  });
  const suggestedStewards = prefill.submitterOrganizations.flatMap(
    ({ organization }) =>
      organization.id === processSteward?.id
        ? []
        : [getProjectSteward(organization)],
  );

  if (!defaultSteward) {
    return <NoStewardOrganization />;
  }

  return (
    <CreateProjectFlowForStewards
      stewards={stewards}
      defaultStewardProfileId={defaultSteward.id}
      suggestedStewards={suggestedStewards}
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
      onStart={onStart}
      onBackToProposals={onBackToProposals}
      // Opened from a card, the person goes back to the results to see it change.
      getReturnPath={onBackToProposals ? undefined : takeWizardOrigin}
      createdDescription={t('createdDescription')}
      createProject={async ({
        stewardProfileIds,
        askedStewardProfileIds,
        updateCadence,
        ...input
      }) => {
        // The server accepts an organization the person may create in and
        // asks any other.
        const { items } =
          await utils.client.projects.createFromProposals.mutate({
            processInstanceId,
            stewardProfileIds: [
              ...new Set([...stewardProfileIds, ...askedStewardProfileIds]),
            ],
            updateCadence,
            projects: [{ ...input, proposalIds: [proposalId] }],
          });
        const [project] = items;

        if (!project) {
          throw new Error('The create returned no project');
        }

        return {
          project,
          asked: project.stewards
            .filter(({ acceptedAt }) => acceptedAt === null)
            .map(({ name }) => name),
        };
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
  suggestedStewards,
  followersDescription,
  processInstanceId,
  onStart,
  onSourceSubmit,
  proposalStep,
  onBackToProposals,
  getReturnPath,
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
  /** Organizations the stewards field suggests. Omit for none. */
  suggestedStewards?: ProjectSteward[];
  /** The sentence on who will follow the project. Omit for none. */
  followersDescription?: string;
  /** The process of the selected proposal. Omit from scratch. */
  processInstanceId?: string;
  /** Records the start of a project from a proposal, on mount. Omit from scratch. */
  onStart?: TrackStart;
  /** Called when the person continues from the source step. */
  onSourceSubmit?: (source: ProjectSource) => void;
  /** The "Which proposal?" step. Omit when the wizard opens on a proposal. */
  proposalStep?: ProposalStep;
  /** Back from the details to the "Which proposal?" step. Omit for none. */
  onBackToProposals?: () => void;
  /** The page to go back to after the create, the toast then opening the project. Omit to open the project. */
  getReturnPath?: () => string | null;
  /** The toast line after the create. Omit for the from-scratch line. */
  createdDescription?: string;
  createProject: (input: CreateProjectInput) => Promise<CreatedProject>;
}) {
  const tWizard = useTranslations('projects.createWizard');
  const tProposal = useTranslations('projects.fromProposal');
  const format = useFormatter();
  const router = useRouter();
  const showNotBuiltYet = useNotBuiltYet();
  const utils = trpc.useUtils();
  const isSubmitting = useRef(false);
  const hasExited = useRef(false);

  useEffect(() => {
    onStart?.({ source: 'proposal', processInstanceId });
  }, [onStart, processInstanceId]);

  const createProject = useMutation({
    mutationFn: async ({ coverFile, ...input }: CreateProjectValues) => {
      const { project, asked } = await createProjectRequest(input);
      const isCoverSaved = await saveCover({
        profileId: project.profileId,
        coverFile,
      });

      return { project, asked, isCoverSaved };
    },
    // Hook-level, so leaving the page mid-request still lands on the project.
    onSuccess: ({ project, asked, isCoverSaved }) => {
      const returnPath = getReturnPath?.() ?? null;
      const projectPath = getProjectPath(project.slug);
      clearWizardOrigin();
      void utils.projects.invalidate();
      // Not push: Back must not reopen the wizard.
      router.replace(returnPath ?? projectPath);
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

      toast.success(tWizard('createdTitle'), {
        description,
        action: returnPath
          ? {
              label: tProposal('openProjectAction'),
              onClick: () => router.push(projectPath),
            }
          : undefined,
      });
    },
    onError: (error) => {
      logger.error('Failed to create a project', { error });
    },
  });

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
      suggestedStewards={suggestedStewards}
      followersDescription={followersDescription}
      onSubmit={submit}
      onExit={exit}
      onOpenDetails={() =>
        trackProjectCreateDetailsOpened({ processInstanceId })
      }
      onSourceSubmit={onSourceSubmit}
      proposalStep={proposalStep}
      onBackToProposals={onBackToProposals}
      onNotBuilt={showNotBuiltYet}
      isSubmitting={createProject.isPending || createProject.isSuccess}
    />
  );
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

/** The names of the organizations asked, or null when the ask failed. */
async function askStewards({
  projectId,
  askedStewardProfileIds,
  addStewards,
}: {
  projectId: string;
  askedStewardProfileIds: string[];
  addStewards: (input: {
    projectId: string;
    stewardProfileIds: string[];
  }) => Promise<Pick<Project, 'stewards'>>;
}): Promise<string[] | null> {
  if (askedStewardProfileIds.length === 0) {
    return [];
  }

  // The project exists now, so a failed ask must not fail the create.
  try {
    const { stewards } = await addStewards({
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
}
