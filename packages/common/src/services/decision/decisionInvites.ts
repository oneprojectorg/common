import { invalidateMultiple } from '@op/cache';
import { OPURLConfig } from '@op/core';
import type { ProfileInvite } from '@op/db/schema';
import { Events, event } from '@op/events';
import type { User } from '@op/supabase/lib';
import { permission } from 'access-zones';

import { getIndividualProfileId } from '../access';
import { createProfileInvites } from '../profile/inviteUsersToProfile';

type DecisionInviteToSend = Pick<
  ProfileInvite,
  'id' | 'email' | 'invitedBy' | 'message'
> & {
  inviter: { name: string } | null;
  profile: { name: string };
};

/**
 * Invites each person to the decision with read-only access and no role. A
 * person who is a member of the decision or holds a pending invite is skipped,
 * and a draft queues the invite until publish. Returns the emails invited.
 *
 * Makes NO access check: the calling service authorizes the requester first.
 */
export const ensureReadOnlyDecisionInvites = async ({
  user,
  decisionProfileId,
  emails,
}: {
  user: User;
  decisionProfileId: string;
  emails: string[];
}): Promise<string[]> => {
  if (emails.length === 0) {
    return [];
  }

  const { details } = await createProfileInvites({
    invitations: emails.map((email) => ({
      email,
      permissions: { profile: permission.READ, decisions: permission.READ },
    })),
    profileId: decisionProfileId,
    requesterProfileId: await getIndividualProfileId(user.id),
    user,
  });

  // The invited people's cached user holds their pending invites.
  if (details.existingUserAuthIds.length > 0) {
    await invalidateMultiple({
      type: 'user',
      paramsList: details.existingUserAuthIds.map((id) => [id]),
    });
  }

  return details.successful;
};

/**
 * Sends the invite email of stored decision invites, in one event. The Inngest
 * workflow stamps `notifiedAt` once each email is delivered.
 */
export const sendDecisionInvites = async (
  invites: DecisionInviteToSend[],
): Promise<void> => {
  const [firstInvite] = invites;
  if (!firstInvite) {
    return;
  }

  // A decision invite is accepted from the home page, as in the first send.
  const inviteUrl = OPURLConfig('APP').ENV_URL;

  await event.send({
    name: Events.profileInviteSent.name,
    data: {
      senderProfileId: firstInvite.invitedBy,
      inviteIds: invites.map((invite) => invite.id),
      invitations: invites.map((invite) => ({
        email: invite.email,
        inviterName: invite.inviter?.name || 'A team member',
        profileName: invite.profile.name,
        inviteUrl,
        personalMessage: invite.message ?? undefined,
      })),
    },
  });
};
