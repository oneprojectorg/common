import { and, count, countDistinct, db, inArray, ne } from '@op/db/client';
import {
  EntityType,
  ProcessStatus,
  ProposalStatus,
  proposals,
} from '@op/db/schema';
import type { User } from '@op/supabase/lib';

/**
 * List invites for the current user by email.
 * No special access check needed - user can only query their own email.
 */
export const listUserInvites = async ({
  user,
  entityType,
  pending,
}: {
  user: User;
  entityType?: string;
  pending?: boolean;
}) => {
  if (!user.email) {
    return [];
  }

  const invites = await db.query.profileInvites.findMany({
    where: {
      email: { ilike: user.email },
      ...(pending === true && { acceptedOn: { isNull: true } }),
      ...(pending === false && { acceptedOn: { isNotNull: true } }),
      // A phase invite holds a place on a phase; the person accepts the
      // decision's invite, never this one.
      profileEntityType: {
        ne: EntityType.PHASE,
        ...(entityType !== undefined && { eq: entityType }),
      },
      // Draft processes hide their invites until publish. notifiedAt only
      // ever reveals an invite (decisions admins are emailed during draft) —
      // it never hides one, so a failed send cannot suppress a released one.
      OR: [
        { notifiedAt: { isNotNull: true } },
        {
          NOT: {
            profile: { processInstance: { status: ProcessStatus.DRAFT } },
          },
        },
      ],
    },
    with: {
      accessRole: true,
      profile: {
        with: {
          avatarImage: true,
          processInstance: {
            with: {
              steward: {
                with: {
                  avatarImage: true,
                },
              },
            },
          },
        },
      },
      inviter: {
        with: {
          avatarImage: true,
        },
      },
    },
    orderBy: {
      createdAt: 'desc',
    },
  });

  // Collect processInstance IDs and fetch proposal counts at the DB level
  const instanceIds = invites.reduce<string[]>((accum, invite) => {
    const id = invite.profile?.processInstance?.id;
    if (id) {
      accum.push(id);
    }
    return accum;
  }, []);

  const countsMap = new Map<
    string,
    { proposalCount: number; participantCount: number }
  >();

  if (instanceIds.length > 0) {
    const counts = await db
      .select({
        processInstanceId: proposals.processInstanceId,
        proposalCount: count(proposals.id),
        participantCount: countDistinct(proposals.submittedByProfileId),
      })
      .from(proposals)
      .where(
        and(
          inArray(proposals.processInstanceId, instanceIds),
          ne(proposals.status, ProposalStatus.DRAFT),
        ),
      )
      .groupBy(proposals.processInstanceId);

    for (const row of counts) {
      countsMap.set(row.processInstanceId, {
        proposalCount: row.proposalCount,
        participantCount: row.participantCount,
      });
    }
  }

  return invites.map((invite) => {
    const instanceId = invite.profile?.processInstance?.id;
    const stats = instanceId ? countsMap.get(instanceId) : undefined;

    return {
      ...invite,
      proposalCount: stats?.proposalCount ?? 0,
      participantCount: stats?.participantCount ?? 0,
    };
  });
};
