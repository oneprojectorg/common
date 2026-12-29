'use client';

import { useFeatureFlag } from '@/hooks/useFeatureFlag';

import { PROJECTS_FEATURE_FLAG } from '../projects/featureFlag';
import { CreateMenu } from './CreateMenu';
import { NewProcessButton } from './NewProcessButton';

export const CreateAction = () => {
  const isProjectsEnabled = useFeatureFlag(PROJECTS_FEATURE_FLAG);

  return isProjectsEnabled ? <CreateMenu /> : <NewProcessButton />;
};
