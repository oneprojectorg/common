import { getUser } from '@/utils/getUser';
import { handleServerError } from '@/utils/handleServerError';
import { ProfileRelationshipType } from '@op/api/encoders';
import {
  HydrationBoundary,
  createServerUtils,
  dehydrate,
} from '@op/api/server';
import { CommonError } from '@op/common';
import { logger } from '@op/logging';
import type { Metadata } from 'next';
import { cache } from 'react';

import { ProjectPage } from '@/components/projects/ProjectPage';
import { getProjectHistoryInput } from '@/components/projects/ProjectPage/projectPageSections';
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
  } catch (error) {
    // The page body turns a missing or forbidden project into a 404 or a 403.
    if (isMissingOrForbidden(error)) {
      return {};
    }
    throw error;
  }
}

const ProjectRoute = async ({
  params,
}: {
  params: Promise<{ slug: string }>;
}) => {
  const { slug } = await params;
  const { utils, queryClient } = await createServerUtils();

  const [project, user] = await Promise.all([
    fetchProject(slug).catch((error: unknown) => handleServerError(error)),
    getUser(),
  ]);

  // The follower and history reads need the project's ids, so they run after
  // the project read. They use the exact inputs of the client queries, so the
  // client renders the counts, the follow state and the history with no request.
  const currentProfileId = user?.currentProfile?.id;
  await Promise.all([
    utils.profile.getRelationships.fetch({
      targetProfileId: project.profileId,
      types: [ProfileRelationshipType.FOLLOWING],
    }),
    currentProfileId && !project.access.update
      ? utils.profile.getRelationships.fetch({
          sourceProfileId: currentProfileId,
          targetProfileId: project.profileId,
          types: [ProfileRelationshipType.FOLLOWING],
        })
      : null,
    // A prefetch does not throw; on failure the card reads again on the client.
    utils.projects.listHistory.prefetchInfinite(
      getProjectHistoryInput(project.id),
    ),
  ]).catch((error: unknown) => {
    // The client queries read again under their own boundaries.
    logger.warn('Project follower prefetch failed', {
      error,
      projectId: project.id,
    });
  });

  return (
    <HydrationBoundary state={dehydrate(queryClient)}>
      <ProjectPage slug={slug} />
    </HydrationBoundary>
  );
};

export default ProjectRoute;

const isMissingOrForbidden = (error: unknown): boolean => {
  const cause = error instanceof Error ? error.cause : null;

  return (
    cause instanceof CommonError && [401, 403, 404].includes(cause.statusCode)
  );
};
