import { db, sql } from '@op/db/client';
import { ProcessStatus } from '@op/db/schema';
import type { User } from '@op/supabase/lib';

import { ConflictError, NotFoundError } from '../../utils';
import {
  ensureReadOnlyDecisionInvites,
  sendDecisionInvites,
} from './decisionInvites';
import { assertPhaseInviteeAdmin } from './phaseInvitees';

/**
 * Sends a phase invitee the email of their pending decision invite again. A
 * person with no pending invite (declined or deleted) is invited again with
 * read-only access.
 *
 * @throws NotFoundError when the profile user is not a member of the phase.
 * @throws ConflictError while the decision is a draft (invites go out on
 *   publish), and when the person is already a member of the decision.
 */
export const resendPhaseInvite = async ({
  user,
  phaseId,
  profileUserId,
}: {
  user: User;
  phaseId: string;
  profileUserId: string;
}): Promise<{ decisionProfileId: string; didCreateInvite: boolean }> => {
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

  const [account, decisionMember] = await Promise.all([
    // The invite is keyed on the account's email; profile_users.email is a
    // copy that is never synced.
    db.query.users.findFirst({
      where: { authUserId: member.authUserId },
      columns: { email: true },
    }),
    db.query.profileUsers.findFirst({
      where: { profileId: decisionProfileId, authUserId: member.authUserId },
      columns: { id: true },
    }),
  ]);
  if (!account?.email) {
    throw new NotFoundError('Phase invitee', profileUserId);
  }
  if (decisionMember) {
    throw new ConflictError('This person has already joined the decision');
  }
  const email = account.email.toLowerCase();

  const invite = await db.query.profileInvites.findFirst({
    where: {
      profileId: decisionProfileId,
      acceptedOn: { isNull: true },
      RAW: (table) => sql`lower(${table.email}) = ${email}`,
    },
    with: {
      profile: { columns: { name: true } },
      inviter: { columns: { name: true } },
    },
  });

  if (invite) {
    await sendDecisionInvites([invite]);
    return { decisionProfileId, didCreateInvite: false };
  }

  // Creating the invite sends its email. A concurrent resend can create it
  // first, and then that call has sent it.
  const invitedEmails = await ensureReadOnlyDecisionInvites({
    user,
    decisionProfileId,
    emails: [email],
  });

  return { decisionProfileId, didCreateInvite: invitedEmails.length > 0 };
};
