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

import { PendingIcon } from './PendingIcon';

/**
 * Follow or Following for the project. The viewer follows as their current
 * profile, as on an organization page.
 */
export const ProjectFollowButton = ({
  project,
}: {
  project: ProjectWithAccess;
}) => {
  const tRoot = useTranslations();
  const { user } = useUser();
  const currentProfileId = user?.currentProfile?.id;

  if (!currentProfileId) {
    return null;
  }

  return (
    <APIErrorBoundary fallbacks={{ default: () => null }}>
      <Suspense
        fallback={
          <Button variant="outline" disabled>
            <LuBell aria-hidden data-icon="inline-start" />
            {tRoot('Follow')}
          </Button>
        }
      >
        <ProjectFollowButtonSuspense
          project={project}
          currentProfileId={currentProfileId}
        />
      </Suspense>
    </APIErrorBoundary>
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
      toast.success(t('followSuccess'), {
        description: t('followSuccessDescription'),
      });
      await refreshFollowers();
    },
    onError: handleError,
  });

  const unfollow = trpc.profile.removeRelationship.useMutation({
    onSuccess: async () => {
      await refreshFollowers();
    },
    onError: handleError,
  });

  const isPending = follow.isPending || unfollow.isPending;

  // No `loading`: it sets native `disabled`, and the focused button would
  // lose focus. The guard blocks a second press instead.
  const handleFollowToggle = () => {
    if (isPending) {
      return;
    }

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
      aria-busy={isPending || undefined}
      onClick={handleFollowToggle}
    >
      {isFollowing ? (
        <>
          <PendingIcon isPending={isPending}>
            <LuCheck aria-hidden data-icon="inline-start" />
          </PendingIcon>
          {t('followingStatus')}
        </>
      ) : (
        <>
          <PendingIcon isPending={isPending}>
            <LuBell aria-hidden data-icon="inline-start" />
          </PendingIcon>
          {tRoot('Follow')}
        </>
      )}
    </Button>
  );
};
