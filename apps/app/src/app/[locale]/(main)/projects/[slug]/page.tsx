import { handleServerError } from '@/utils/handleServerError';
import {
  HydrationBoundary,
  createServerUtils,
  dehydrate,
} from '@op/api/server';
import type { Metadata } from 'next';
import { cache } from 'react';

import { ProjectPage } from '@/components/projects/ProjectPage';
import { assertProjectsEnabled } from '@/components/projects/assertProjectsEnabled';

// cache() lets generateMetadata and the page share one read per request. The
// read also fills the query client that HydrationBoundary dehydrates.
const fetchProject = cache(async (slug: string) => {
  const { utils } = await createServerUtils();
  return utils.projects.get.fetch({ slug });
});

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  await assertProjectsEnabled();
  const { slug } = await params;

  try {
    const project = await fetchProject(slug);
    return { title: project.name };
  } catch {
    // The page body maps the same failure to a 404 or a 403.
    return {};
  }
}

const ProjectRoute = async ({
  params,
}: {
  params: Promise<{ slug: string }>;
}) => {
  const { slug } = await params;
  const { queryClient } = await createServerUtils();

  try {
    await fetchProject(slug);
  } catch (error) {
    handleServerError(error);
  }

  return (
    <HydrationBoundary state={dehydrate(queryClient)}>
      <ProjectPage slug={slug} />
    </HydrationBoundary>
  );
};

export default ProjectRoute;
