// Moderation alerts are an operational duty, not a subscription: they bypass
// the notification-preference filter on purpose.
import {
  type EmailRecipient,
  listIndividualProfileRecipients,
  listProfileRecipients,
} from '@op/common';
import { selectEmailRecipients } from '@op/common/client';
import { OPURLConfig } from '@op/core';
import { db, eq } from '@op/db/client';
import { posts, profiles, users } from '@op/db/schema';
import { Events, inngest } from '@op/events';
import { logger } from '@op/logging';

const { contentFlagged } = Events;

type Recipient = {
  candidates: Array<EmailRecipient>;
  name: string | null;
  contentType: 'post' | 'proposal' | 'comment' | 'account';
  /** Title of the flagged item, when it has one of its own. */
  contentName?: string;
  /** Link to the flagged item, when it is still reachable. */
  contentUrl?: string;
};

/**
 * Resolves the author's addresses + display name for the flagged item. Returns
 * null when the item or its author can't be found (deleted, anonymous, etc.).
 */
const resolveRecipient = async (
  itemType: string,
  itemId: string,
): Promise<Recipient | null> => {
  if (itemType === 'post') {
    const [row] = await db
      .select({
        authorProfileId: profiles.id,
        authorProfileType: profiles.type,
        name: profiles.name,
        parentPostId: posts.parentPostId,
      })
      .from(posts)
      .leftJoin(profiles, eq(posts.profileId, profiles.id))
      .where(eq(posts.id, itemId))
      .limit(1);
    if (!row) {
      return null;
    }
    return {
      candidates:
        row.authorProfileId && row.authorProfileType
          ? await listProfileRecipients({
              id: row.authorProfileId,
              type: row.authorProfileType,
            })
          : [],
      name: row.name,
      contentType: row.parentPostId ? 'comment' : 'post',
    };
  }

  if (itemType === 'proposal') {
    const proposal = await db.query.proposals.findFirst({
      where: { id: itemId },
      columns: { profileId: true, moderationDetachedAt: true },
      with: {
        profile: { columns: { name: true } },
        submittedBy: { columns: { id: true, type: true, name: true } },
        processInstance: { with: { profile: { columns: { slug: true } } } },
      },
    });
    if (!proposal) {
      return null;
    }

    const processSlug = proposal.processInstance?.profile?.slug;
    if (!processSlug) {
      logger.warn(
        'Flagged proposal has no process profile slug; omitting link',
        {
          itemId,
        },
      );
    }

    return {
      candidates: await listProfileRecipients(proposal.submittedBy),
      name: proposal.submittedBy.name,
      contentType: 'proposal',
      // Names the proposal in the body. It carries the whole weight when the
      // proposal is detached and there's no link to follow.
      contentName: proposal.profile.name,
      // A moderation detach hides the proposal from every query, so linking a
      // detached one would only 404 — send the bare notice in that case.
      contentUrl:
        processSlug && !proposal.moderationDetachedAt
          ? `${OPURLConfig('APP').ENV_URL}/decisions/${processSlug}/proposal/${proposal.profileId}`
          : undefined,
    };
  }

  if (itemType === 'user') {
    const [row] = await db
      .select({ name: users.name, profileId: users.profileId })
      .from(users)
      .where(eq(users.id, itemId))
      .limit(1);
    if (!row) {
      return null;
    }

    return {
      candidates: row.profileId
        ? await listIndividualProfileRecipients(row.profileId)
        : [],
      name: row.name,
      contentType: 'account',
    };
  }

  return null;
};

/**
 * Emails the author when their content is flagged.
 */
export const sendContentFlaggedNotification = inngest.createFunction(
  { id: 'sendContentFlaggedNotification' },
  { event: contentFlagged.name },
  async ({ event, step }) => {
    const { itemType, itemId } = contentFlagged.schema.parse(event.data);

    await step.run('send-flagged-email', async () => {
      const recipient = await resolveRecipient(itemType, itemId);
      const recipients = recipient
        ? selectEmailRecipients(recipient.candidates)
        : [];

      if (!recipient || recipients.length === 0) {
        logger.info('No recipient email for flagged content', {
          itemType,
          itemId,
        });
        return;
      }

      const { OPBatchSend, ContentFlaggedEmail } = await import('@op/emails');

      const { errors } = await OPBatchSend(
        recipients.map((to) => ({
          to,
          subject: `Your ${recipient.contentType} has been flagged`,
          component: () =>
            ContentFlaggedEmail({
              recipientName: recipient.name ?? undefined,
              contentType: recipient.contentType,
              contentName: recipient.contentName,
              contentUrl: recipient.contentUrl,
            }),
        })),
      );

      if (errors.length > 0) {
        throw new Error(`Email send failed: ${JSON.stringify(errors)}`);
      }
    });

    return { notified: true };
  },
);
