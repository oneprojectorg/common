import { db } from '@op/db/client';
import { EntityType, Visibility } from '@op/db/schema';
import type { User } from '@op/supabase/lib';
import { checkPermission, permission } from 'access-zones';

import { NotFoundError } from '../../utils';
import {
  assertInstanceProfileAccess,
  assertProfileTypeAccess,
  getCurrentProfileId,
  getProfileAccessRoles,
} from '../access';
import { assertCanReadProjectPosts } from '../posts/access';
import { getProjectAccessRoles } from '../projects';
import { hasActiveModerationFlag } from './moderationVisibility';
import type { ModerationItemType } from './types';

/**
 * Asserts the caller can actually see the item they're flagging, and that it
 * exists. Flagging ships the item's text and signed attachment URLs to the
 * external moderation provider, so it must be gated like reading the item —
 * otherwise a caller could exfiltrate restricted content (or probe for ids) by
 * flagging it. Mirrors the read-path checks: posts gate like `getPost`,
 * proposals like `getProposal`; user profiles are platform-visible, so a user
 * item only needs to exist.
 *
 * `user` is optional: a sessionless caller resolves to public grants only (via
 * the `GLOBAL_USER_PUBLIC` fallback in the access helpers), so they can flag a
 * publicly readable item but are denied anything restricted — exactly the read
 * path's behavior for an anonymous visitor.
 *
 * Two intentional carve-outs from the read path:
 *  - DRAFT proposals are NOT gated here — drafts are reportable.
 *  - HIDDEN proposals and already-flagged posts ARE gated, so content that's
 *    restricted from a reader can't be shipped to the vendor by flagging it.
 */
export const assertModerationItemAccess = async ({
  itemType,
  itemId,
  user,
}: {
  itemType: ModerationItemType;
  itemId: string;
  user?: User;
}): Promise<void> => {
  if (itemType === 'post') {
    return assertModerationPostAccess({ itemId, user });
  }

  if (itemType === 'proposal') {
    return assertModerationProposalAccess({ itemId, user });
  }

  // itemType === 'user': profiles are platform-visible, so existence is the
  // only gate — a nonexistent id must not create a queue entry or an email.
  const row = await db.query.users.findFirst({
    where: { id: itemId },
    columns: { id: true },
  });
  if (!row) {
    throw new NotFoundError('User', itemId);
  }
};

// The type policy in `assertModerationItemAccess` lets a project pass, so a
// project post takes the post read gate here. Returns whether the post is on a
// project.
const assertProjectPostReadAccess = async ({
  user,
  profileIds,
}: {
  user?: User;
  profileIds: string[];
}): Promise<boolean> => {
  if (profileIds.length === 0) {
    return false;
  }
  const projectProfile = await db.query.profiles.findFirst({
    where: { id: { in: profileIds }, type: EntityType.PROJECT },
    columns: { id: true },
  });
  if (projectProfile) {
    await assertCanReadProjectPosts({ user });
  }
  return projectProfile !== undefined;
};

const assertModerationPostAccess = async ({
  itemId,
  user,
}: {
  itemId: string;
  user?: User;
}): Promise<void> => {
  const post = await db.query.posts.findFirst({
    where: { id: itemId },
    columns: {
      id: true,
      profileId: true,
      rootProfileId: true,
    },
  });
  if (!post) {
    throw new NotFoundError('Post', itemId);
  }

  // Prefer the pinned rootProfileId gate when present; legacy posts written
  // before the gate fall back to the postsToProfiles index (same as getPost).
  const profileIds = post.rootProfileId
    ? [post.rootProfileId]
    : (
        await db.query.postsToProfiles.findMany({
          where: { postId: itemId },
          columns: { profileId: true },
        })
      ).map((row) => row.profileId);

  await assertProfileTypeAccess({
    user,
    profileIds,
    policies: {
      [EntityType.DECISION]: { decisions: permission.READ },
    },
  });
  const isProjectPost = await assertProjectPostReadAccess({ user, profileIds });

  // An already-flagged post is restricted to its author + root-profile admins
  // (see getPost's gate); only that audience may flag it, so hidden content
  // can't be shipped to the vendor by re-flagging. A sessionless caller is
  // neither. getCurrentProfileId is memoized, sharing submitUserFlag's lookup.
  if (await hasActiveModerationFlag('post', post.id)) {
    const actorProfileId = user
      ? await getCurrentProfileId(user.id)
      : undefined;
    const isAuthor =
      actorProfileId !== undefined && post.profileId === actorProfileId;
    if (!isAuthor) {
      // A project's steward organizations moderate it (ADR 0027).
      const getRootProfileRoles = isProjectPost
        ? getProjectAccessRoles
        : getProfileAccessRoles;
      const rootProfileRoles =
        user && post.rootProfileId
          ? await getRootProfileRoles({
              user,
              profileId: post.rootProfileId,
            })
          : [];
      const isAdmin = checkPermission(
        { profile: permission.ADMIN },
        rootProfileRoles,
      );
      if (!isAdmin) {
        throw new NotFoundError('Post', itemId);
      }
    }
  }
};

const assertModerationProposalAccess = async ({
  itemId,
  user,
}: {
  itemId: string;
  user?: User;
}): Promise<void> => {
  const proposal = await db.query.proposals.findFirst({
    where: { id: itemId },
    with: { processInstance: true },
  });
  if (!proposal) {
    throw new NotFoundError('Proposal', itemId);
  }

  // Reused for the instance-admin check below, mirroring getProposal.
  const instanceRoles = await assertInstanceProfileAccess({
    user,
    instance: proposal.processInstance,
    profilePermissions: { decisions: permission.READ },
    orgFallbackPermissions: [
      { decisions: permission.READ },
      { decisions: permission.ADMIN },
    ],
  });

  // HIDDEN or already-flagged proposals are restricted beyond plain instance
  // read — visible only to proposal-level members or instance admins (mirrors
  // getProposal), so restricted content can't be shipped to the vendor by an
  // instance member with only process read. DRAFT stays reportable.
  const isRestricted =
    proposal.visibility === Visibility.HIDDEN ||
    (await hasActiveModerationFlag('proposal', proposal.id));
  if (isRestricted) {
    const proposalRoles = await getProfileAccessRoles({
      user,
      profileId: proposal.profileId,
    });
    const isInstanceAdmin = checkPermission(
      { profile: permission.ADMIN },
      instanceRoles,
    );
    if (proposalRoles.length === 0 && !isInstanceAdmin) {
      throw new NotFoundError('Proposal', itemId);
    }
  }
};
