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
import { useEffect, useRef } from 'react';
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
import { getStewardOrganizations } from './getStewardOrganizations';
import {
  trackProjectCreateExited,
  trackProjectCreateStarted,
} from './projectAnalytics';
import { uploadProjectCover } from './uploadProjectCover';

const HTTP_STATUS_FORBIDDEN = 403;

export function CreateProjectFlow() {
  const { user } = useRequiredUser();
  const stewards = getStewardOrganizations(user);
  // The current profile when the person may create in it, else the first.
  const defaultSteward =
    stewards.find((steward) => steward.id === user.currentProfileId) ??
    stewards[0];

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
    mutationFn: async ({ coverFile, ...input }: CreateProjectValues) => {
      const project = await utils.client.projects.create.mutate(input);

      if (!coverFile) {
        return { project, isCoverSaved: true };
      }

      // The project exists now, so a failed photo must not fail the create.
      try {
        await uploadProjectCover({
          client: utils.client,
          profileId: project.profileId,
          file: coverFile,
        });

        return { project, isCoverSaved: true };
      } catch (error) {
        logger.error('Failed to save the cover photo of a new project', {
          error,
          projectId: project.id,
        });

        return { project, isCoverSaved: false };
      }
    },
    // Hook-level, so leaving the page mid-request still lands on the project.
    onSuccess: ({ project, isCoverSaved }) => {
      clearWizardOrigin();
      // Not push: Back must not reopen the wizard.
      router.replace(getProjectPath(project.slug));
      const [steward] = project.stewards;
      let description;
      if (!isCoverSaved) {
        description = tWizard('coverNotSavedDescription');
      } else if (steward) {
        description = tWizard.rich('createdDescription', {
          steward: steward.name,
          bdi: (chunks) => <bdi>{chunks}</bdi>,
        });
      }

      toast.success(tWizard('createdTitle'), { description });
    },
    onError: (error) => {
      logger.error('Failed to create a project', { error });
    },
  });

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
