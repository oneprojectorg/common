import { db } from '@op/db/client';
import { ProposalStatus } from '@op/db/schema';

import { hasEmail } from '../../utils/email';
import { listMemberProfileRecipients } from '../email/recipients';
import { filterByNotificationPreference } from '../user/notificationPreferences';
import { resolvePhases } from './instancePhases';
import { getInstanceCurrentPhase } from './utils/instance';
import { isProposalReachable } from './utils/proposal';

export type ProposalRejectionNotification = {
  proposalName: string;
  /** App URLs address a proposal by its profile id, not its own id. */
  proposalProfileId: string;
  /** The phase it did not advance to; absent when none is configured. */
  phaseName?: string;
  /** The profile running the process, shown as the email's sender. */
  stewardName?: string;
  processProfileSlug: string;
  /** Authors of the rejected proposal, minus the admin who rejected it. */
  recipients: Array<{ email: string }>;
};

export type ListProposalRejectionRecipientsResult =
  | { ok: true; notification: ProposalRejectionNotification }
  | {
      ok: false;
      reason: 'notRejected' | 'proposalUnavailable' | 'noRecipients';
    };

/**
 * Who hears about a rejection, and the copy they need. Re-read at send time
 * because the notification is debounced and the toast puts Undo one tap away —
 * a rejection reversed inside that window must not still email the author.
 * Empty outcomes return a reason rather than throwing. Nothing to authorize:
 * the audience is derived, not requested.
 */
export async function listProposalRejectionRecipients({
  proposalId,
  actorAuthUserId,
}: {
  proposalId: string;
  actorAuthUserId: string;
}): Promise<ListProposalRejectionRecipientsResult> {
  const proposal = await db.query.proposals.findFirst({
    where: { id: proposalId },
    with: {
      profile: true,
      processInstance: { with: { profile: true, steward: true } },
    },
  });

  if (!proposal) {
    return { ok: false, reason: 'proposalUnavailable' };
  }

  // Undone inside the debounce window.
  if (proposal.status !== ProposalStatus.REJECTED) {
    return { ok: false, reason: 'notRejected' };
  }

  const processInstance = proposal.processInstance;

  if (!processInstance?.profile || !isProposalReachable(proposal)) {
    return { ok: false, reason: 'proposalUnavailable' };
  }

  const authors = await filterByNotificationPreference({
    recipients: await listMemberProfileRecipients(proposal.profileId),
    category: 'proposalsAndComments',
    channel: 'email',
  });

  // An admin rejecting their own proposal should not be emailed about it.
  const recipients = authors
    .filter(hasEmail)
    .filter(({ authUserId }) => authUserId !== actorAuthUserId)
    .map(({ email }) => ({ email }));

  if (recipients.length === 0) {
    return { ok: false, reason: 'noRecipients' };
  }

  const currentPhase = getInstanceCurrentPhase(
    await resolvePhases({ instance: processInstance }),
  );

  return {
    ok: true,
    notification: {
      proposalName: proposal.profile.name,
      proposalProfileId: proposal.profileId,
      phaseName: currentPhase?.name,
      stewardName: processInstance.steward?.name,
      processProfileSlug: processInstance.profile.slug,
      recipients,
    },
  };
}
