'use client';

import { useRequiredUser } from '@/utils/UserProvider';
import { trpc } from '@op/api/client';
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
import { toast } from '@op/sense/Toast';
import { useMutation } from '@tanstack/react-query';
import { useFormatter } from 'next-intl';
import { type ReactNode, useEffect, useRef } from 'react';
import { LuFolder } from 'react-icons/lu';

import { useRouter, useTranslations } from '@/lib/i18n';

import {
  clearWizardOrigin,
  takeWizardOrigin,
} from '@/components/decisions/CreateProcessWizard/wizardProgress';
import { getHttpStatus } from '@/components/decisions/DevelopProposals/getHttpStatus';

import { useNotBuiltYet } from '../notBuiltYet';
import { PROJECTS_PATH, getProjectPath } from '../paths';
import { CreateProjectWizard } from './CreateProjectWizard';
import type { ProjectSteward } from './ProjectStewardsField';
import type { CreateProjectValues, WizardScreen } from './flow';
import {
  getDefaultStewardOrganization,
  getStewardOrganizations,
} from './getStewardOrganizations';
import {
  trackProjectCreateExited,
  trackProjectCreateStarted,
} from './projectAnalytics';
import { uploadProjectCover } from './uploadProjectCover';

const HTTP_STATUS_FORBIDDEN = 403;

export function CreateProjectFlow() {
  const { user } = useRequiredUser();
  const stewards = getStewardOrganizations(user);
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
    />
  );
}

function CreateProjectFlowForStewards({
  stewards,
  defaultStewardProfileId,
}: {
  stewards: ProjectSteward[];
  defaultStewardProfileId: string;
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
    trackProjectCreateStarted();
  }, []);

  const createProject = useMutation({
    mutationFn: async ({
      coverFile,
      askedStewardProfileIds,
      ...input
    }: CreateProjectValues) => {
      // Creating needs the create bits in each steward, so the other
      // organizations are asked once the project exists.
      const project = await utils.client.projects.create.mutate(input);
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
        toast.error(
          getHttpStatus(error) === HTTP_STATUS_FORBIDDEN
            ? tWizard('createForbiddenError')
            : tWizard('createError'),
        );
      },
    });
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
      onSubmit={submit}
      onExit={exit}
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
