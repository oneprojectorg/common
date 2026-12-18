import { APIErrorBoundary } from '@/utils/APIErrorBoundary';
import { useUser } from '@/utils/UserProvider';
import { trpc } from '@op/api/client';
import {
  ProfileRelationshipType,
  type ProjectWithAccess,
} from '@op/api/encoders';
import { logger } from '@op/logging/client';
import { Button } from '@op/sense/Button';
import { toast } from '@op/sense/Toast';
import { Suspense } from 'react';
import { LuBell, LuCheck } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import {
  trackProjectFollowed,
  trackProjectUnfollowed,
} from './projectAnalytics';

/**
 * Follow or Following for the project. The viewer follows as their current
 * profile, as on an organization page.
 */
export const ProjectFollowButton = ({
  project,
}: {
  project: ProjectWithAccess;
}) => {
  const { user } = useUser();
  const currentProfileId = user?.currentProfile?.id;

  if (!currentProfileId) {
    return null;
  }

  return (
    <span aria-live="polite">
      <APIErrorBoundary fallbacks={{ default: () => null }}>
        <Suspense fallback={<Button variant="outline" disabled loading />}>
          <ProjectFollowButtonSuspense
            project={project}
            currentProfileId={currentProfileId}
          />
        </Suspense>
      </APIErrorBoundary>
    </span>
  );
};

const ProjectFollowButtonSuspense = ({
  project,
  currentProfileId,
}: {
  project: ProjectWithAccess;
  currentProfileId: string;
}) => {
  const t = useTranslations('projects.page');
  const tRoot = useTranslations();
  const utils = trpc.useUtils();

  const [relationships] = trpc.profile.getRelationships.useSuspenseQuery({
    sourceProfileId: currentProfileId,
    targetProfileId: project.profileId,
    types: [ProfileRelationshipType.FOLLOWING],
  });
  const isFollowing = (relationships.following ?? []).length > 0;

  // The relationship procedures register no realtime channel for a project
  // profile, so the follow state and the follower count refresh here.
  const refreshFollowers = () => utils.profile.getRelationships.invalidate();

  const handleError = (error: unknown) => {
    logger.error('Project follow change failed', {
      error,
      projectId: project.id,
    });
    toast.error(tRoot("That didn't work"));
  };

  const follow = trpc.profile.addRelationship.useMutation({
    onSuccess: async () => {
      trackProjectFollowed({ projectId: project.id });
      toast.success(t('followSuccess'), {
        description: t('followSuccessDescription'),
      });
      await refreshFollowers();
    },
    onError: handleError,
  });

  const unfollow = trpc.profile.removeRelationship.useMutation({
    onSuccess: async () => {
      trackProjectUnfollowed({ projectId: project.id });
      await refreshFollowers();
    },
    onError: handleError,
  });

  const isPending = follow.isPending || unfollow.isPending;

  const handleFollowToggle = () => {
    const input = {
      targetProfileId: project.profileId,
      relationshipType: ProfileRelationshipType.FOLLOWING,
    };

    if (isFollowing) {
      unfollow.mutate(input);
    } else {
      follow.mutate({ ...input, pending: false });
    }
  };

  return (
    <Button
      variant={isFollowing ? 'secondary' : 'outline'}
      loading={isPending}
      onClick={handleFollowToggle}
    >
      {isFollowing ? (
        <>
          <LuCheck aria-hidden data-icon="inline-start" />
          {t('followingStatus')}
        </>
      ) : (
        <>
          <LuBell aria-hidden data-icon="inline-start" />
          {tRoot('Follow')}
        </>
      )}
    </Button>
  );
};
