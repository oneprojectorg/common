'use client';

import { getPublicUrl } from '@/utils';
import { useRequiredUser } from '@/utils/UserProvider';
import { trpc } from '@op/api/client';
import { logger } from '@op/logging/client';
import { toast } from '@op/sense/Toast';
import { useMutation } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';

import { useRouter, useTranslations } from '@/lib/i18n';

import {
  clearWizardOrigin,
  takeWizardOrigin,
} from '@/components/decisions/CreateProcessWizard/wizardProgress';

import { useNotBuiltYet } from '../notBuiltYet';
import { PROJECTS_PATH, getProjectPath } from '../paths';
import { CreateProjectWizard } from './CreateProjectWizard';
import type { ProjectSteward } from './ProjectStewardsField';
import type { CreateProjectValues, WizardScreen } from './flow';
import {
  trackProjectCreateExited,
  trackProjectCreateStarted,
} from './projectAnalytics';
import { uploadProjectCover } from './uploadProjectCover';

export function CreateProjectFlow() {
  const tWizard = useTranslations('projects.createWizard');
  const router = useRouter();
  const showNotBuiltYet = useNotBuiltYet();
  const utils = trpc.useUtils();
  const { user } = useRequiredUser();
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
      toast.success(tWizard('createdTitle'), {
        description: isCoverSaved
          ? tWizard('createdDescription')
          : tWizard('coverNotSavedDescription'),
      });
    },
    onError: (error) => {
      logger.error('Failed to create a project', { error });
    },
  });

  const profile = user.profile;
  const stewards: ProjectSteward[] = profile
    ? [
        {
          id: profile.id,
          name: profile.name,
          avatarUrl: getPublicUrl(profile.avatarImage?.name),
          description: tWizard('stewardRoleDescription'),
        },
      ]
    : [];

  const submit = (values: CreateProjectValues) => {
    if (isSubmitting.current) {
      return;
    }

    isSubmitting.current = true;

    // Per-call, so it runs only while this screen is still mounted.
    createProject.mutate(values, {
      onError: () => {
        isSubmitting.current = false;
        toast.error(tWizard('createError'));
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
      onSubmit={submit}
      onExit={exit}
      onNotBuilt={showNotBuiltYet}
      isSubmitting={createProject.isPending || createProject.isSuccess}
    />
  );
}
