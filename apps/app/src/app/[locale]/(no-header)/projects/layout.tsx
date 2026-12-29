import type { ReactNode } from 'react';

import { assertProjectsEnabled } from '@/components/projects/assertProjectsEnabled';

const ProjectsLayout = async ({ children }: { children: ReactNode }) => {
  await assertProjectsEnabled();

  return children;
};

export default ProjectsLayout;
