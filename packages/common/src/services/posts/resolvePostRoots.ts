import { db } from '@op/db/client';
import {
  EntityType,
  type Profile,
  posts,
  processInstances,
  profiles,
  proposals,
} from '@op/db/schema';
import { eq } from 'drizzle-orm';

import { CommonError } from '../../utils';

export type ResolvedPostRoots = {
  rootProfileId: string | null;
  rootPostId: string | null;
  /** The type of `targetProfileId` on a top-level post. Null on a reply. */
  targetProfileType: Profile['type'] | null;
  /** The type of `rootProfileId`. Null when it is null. */
  rootProfileType: Profile['type'] | null;
  /**
   * The root decision's instance, when the walk went through a proposal and
   * read it anyway. Null on every other path; a wrapper rather than a bare
   * `instanceData` so "not resolved" can't be confused with a null column.
   */
  resolvedInstance: {
    id: string;
    instanceData: unknown;
    currentStateId: string | null;
  } | null;
};

// Resolves the two write-time root columns for a new post:
//   - rootProfileId: the profile whose membership/permission gates read
//     access. Top-level on decision/org/project/individual = that profile id.
//     Top-level on a proposal = the proposal's parent decision profile id
//     (proposals carry no permissions of their own). Comment/reply =
//     inherits the parent post's rootProfileId. NULL when no profile context
//     can be resolved.
//   - rootPostId: the thread's top-level post. NULL for top-level posts.
//     For replies at any depth, points at the original top-level post.
export const resolvePostRoots = async ({
  targetProfileId,
  parentPostId,
}: {
  targetProfileId?: string | null;
  parentPostId?: string | null;
}): Promise<ResolvedPostRoots> => {
  if (parentPostId) {
    const [parent] = await db
      .select({
        id: posts.id,
        rootProfileId: posts.rootProfileId,
        rootPostId: posts.rootPostId,
        rootProfileType: profiles.type,
      })
      .from(posts)
      .leftJoin(profiles, eq(profiles.id, posts.rootProfileId))
      .where(eq(posts.id, parentPostId))
      .limit(1);

    if (!parent) {
      throw new CommonError('Parent post not found');
    }

    return {
      rootProfileId: parent.rootProfileId,
      // If the parent has no rootPostId, the parent IS the thread root.
      // Otherwise propagate the parent's root so deep replies all share one.
      rootPostId: parent.rootPostId ?? parent.id,
      targetProfileType: null,
      rootProfileType: parent.rootProfileType,
      resolvedInstance: null,
    };
  }

  if (targetProfileId) {
    const [profile] = await db
      .select({ id: profiles.id, type: profiles.type })
      .from(profiles)
      .where(eq(profiles.id, targetProfileId))
      .limit(1);

    if (!profile) {
      throw new CommonError('Target profile not found');
    }

    // Proposals don't carry their own permissions — gate resolves up to the
    // parent decision's profile.
    if (profile.type === EntityType.PROPOSAL) {
      const [parent] = await db
        .select({
          decisionProfileId: processInstances.profileId,
          instanceId: processInstances.id,
          instanceData: processInstances.instanceData,
          currentStateId: processInstances.currentStateId,
        })
        .from(proposals)
        .innerJoin(
          processInstances,
          eq(processInstances.id, proposals.processInstanceId),
        )
        .where(eq(proposals.profileId, profile.id))
        .limit(1);

      if (!parent?.decisionProfileId) {
        throw new CommonError('Proposal has no parent decision');
      }
      return {
        rootProfileId: parent.decisionProfileId,
        rootPostId: null,
        targetProfileType: profile.type,
        rootProfileType: EntityType.DECISION,
        resolvedInstance: {
          id: parent.instanceId,
          instanceData: parent.instanceData,
          currentStateId: parent.currentStateId,
        },
      };
    }

    return {
      rootProfileId: profile.id,
      rootPostId: null,
      targetProfileType: profile.type,
      rootProfileType: profile.type,
      resolvedInstance: null,
    };
  }

  return {
    rootProfileId: null,
    rootPostId: null,
    targetProfileType: null,
    rootProfileType: null,
    resolvedInstance: null,
  };
};
