import { db } from '@op/db/client';
import type { User } from '@op/supabase/lib';

import { ConflictError, NotFoundError } from '../../utils';
import {
  ensureReadOnlyDecisionInvites,
  sendDecisionInvites,
} from './decisionInvites';
import { assertPhaseInviteeAdmin, readPhaseInvitees } from './phaseInvitees';

/** Sends the pending decision invite again, or creates it when there is none. */
export const resendPhaseInvite = async ({
  user,
  phaseId,
  email: inviteeEmail,
}: {
  user: User;
  phaseId: string;
  email: string;
}): Promise<{ decisionProfileId: string; didCreateInvite: boolean }> => {
  const { phaseProfileId, decisionProfileId, isDraft } =
    await assertPhaseInviteeAdmin({ user, phaseId });

  if (isDraft) {
    throw new ConflictError('Invites are sent when the decision is published');
  }

  const [invitee] = await readPhaseInvitees({
    phaseProfileId,
    decisionProfileId,
    email: inviteeEmail,
  });
  if (!invitee) {
    throw new NotFoundError('Phase invitee', inviteeEmail);
  }
  if (invitee.status === 'joined') {
    throw new ConflictError('This person has already joined the decision');
  }
  // The account's email: profile_users.email is a copy that is never synced.
  const email = invitee.email.toLowerCase();

  const invite = await db.query.profileInvites.findFirst({
    where: {
      profileId: decisionProfileId,
      email,
      acceptedOn: { isNull: true },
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

  // Creating the invite sends its email.
  const invitedEmails = await ensureReadOnlyDecisionInvites({
    user,
    decisionProfileId,
    emails: [email],
  });

  return { decisionProfileId, didCreateInvite: invitedEmails.length > 0 };
};
