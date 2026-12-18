'use client';

import { useFeatureFlag } from '@/hooks/useFeatureFlag';
import { getPublicUrl } from '@/utils';
import { useRequiredUser } from '@/utils/UserProvider';
import { toast } from '@op/sense/Toast';
import { useEffect, useRef } from 'react';

import { useRouter, useTranslations } from '@/lib/i18n';

import { CreateProjectWizard } from './CreateProjectWizard';
import type { ProjectSteward } from './ProjectStewardsField';
import type { CreateProjectValues, WizardScreen } from './flow';
import {
  trackProjectCreateExited,
  trackProjectCreateStarted,
} from './projectAnalytics';

const PROJECTS_PATH = '/projects';

export function CreateProjectFlow() {
  // restack: replace with the gate from feat/projects-nav
  const isProjectsEnabled = useFeatureFlag('projects');

  if (!isProjectsEnabled) {
    return <div className="h-dvh bg-muted" />;
  }

  return <CreateProjectFlowContent />;
}

function CreateProjectFlowContent() {
  const t = useTranslations('projects');
  const tWizard = useTranslations('projects.createWizard');
  const router = useRouter();
  const { user } = useRequiredUser();
  const hasStarted = useRef(false);

  useEffect(() => {
    // Once per visit, also under Strict Mode's second effect run.
    if (hasStarted.current) {
      return;
    }

    hasStarted.current = true;
    trackProjectCreateStarted();
  }, []);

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

  const showNotBuilt = () => toast(t('notBuiltYet'));

  const submit = (values: CreateProjectValues) => {
    // phase 2: trpc.projects.create
    void values;
    showNotBuilt();
  };

  const exit = (screen: WizardScreen) => {
    trackProjectCreateExited({ step: screen });
    router.push(PROJECTS_PATH);
  };

  return (
    <CreateProjectWizard
      stewards={stewards}
      onSubmit={submit}
      onExit={exit}
      onNotBuilt={showNotBuilt}
    />
  );
}
