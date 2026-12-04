import { OPURLConfig } from '@op/core';
import { db, sql } from '@op/db/client';
import { ProcessStatus, users } from '@op/db/schema';
import { Events, event } from '@op/events';
import type { User } from '@op/supabase/lib';

import { ConflictError, NotFoundError } from '../../utils';
import { assertPhaseInviteeAdmin } from './phaseInvitees';

/**
 * Sends a phase invitee the email of their pending decision invite again.
 *
 * @throws NotFoundError when the profile user is not a member of the phase.
 * @throws ConflictError while the decision is a draft (invites go out on
 *   publish), and when the person has no pending decision invite.
 */
export const resendPhaseInvite = async ({
  user,
  phaseId,
  profileUserId,
}: {
  user: User;
  phaseId: string;
  profileUserId: string;
}): Promise<void> => {
  const { phaseProfileId, decisionProfileId, processStatus } =
    await assertPhaseInviteeAdmin({ user, phaseId });

  if (processStatus === ProcessStatus.DRAFT) {
    throw new ConflictError('Invites are sent when the decision is published');
  }

  const member = await db.query.profileUsers.findFirst({
    where: { id: profileUserId, profileId: phaseProfileId },
    columns: { authUserId: true },
  });
  if (!member) {
    throw new NotFoundError('Phase invitee', profileUserId);
  }

  // The invite is keyed on the account's email; profile_users.email is a
  // copy that is never synced.
  const invite = await db.query.profileInvites.findFirst({
    where: {
      profileId: decisionProfileId,
      acceptedOn: { isNull: true },
      RAW: (table) => sql`lower(${table.email}) = (
        SELECT lower(${users.email}) FROM ${users}
        WHERE ${users.authUserId} = ${member.authUserId}
      )`,
    },
    with: {
      profile: { columns: { name: true, slug: true } },
      inviter: { columns: { name: true } },
    },
  });
  if (!invite) {
    throw new ConflictError('This person has no pending invite to resend');
  }

  // The Inngest workflow stamps notifiedAt once the email is delivered.
  await event.send({
    name: Events.profileInviteSent.name,
    data: {
      senderProfileId: invite.invitedBy,
      inviteIds: [invite.id],
      invitations: [
        {
          email: invite.email,
          inviterName: invite.inviter.name || 'A team member',
          profileName: invite.profile.name,
          inviteUrl: `${OPURLConfig('APP').ENV_URL}/decisions/${invite.profile.slug}/invite`,
          personalMessage: invite.message ?? undefined,
        },
      ],
    },
  });
};
