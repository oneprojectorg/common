import { listProfileRecipients, getPhases } from '@op/common';
import { selectEmailRecipients } from '@op/common/client';
import { OPURLConfig } from '@op/core';
import { db } from '@op/db/client';
import {
  decisionsVoteSubmissions,
  processInstances,
  profiles,
} from '@op/db/schema';
import { OPBatchSend, VoteSubmittedEmail } from '@op/emails';
import { Events, inngest } from '@op/events';
import { logger } from '@op/logging';
import { eq } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';

const { voteSubmitted } = Events;

interface PhaseData {
  phaseId: string;
  name?: string;
  startDate?: string;
}

function getNextSteps(
  phases: PhaseData[],
  currentStateId: string | null,
): { name: string; date?: string }[] {
  const currentIndex = phases.findIndex((p) => p.phaseId === currentStateId);
  if (currentIndex === -1) {
    return [];
  }

  return phases.slice(currentIndex + 1).map((phase) => ({
    name: phase.name ?? '',
    date: phase.startDate
      ? new Date(phase.startDate).toLocaleDateString('en-US', {
          month: 'short',
          day: 'numeric',
          year: 'numeric',
        })
      : undefined,
  }));
}

export const sendVoteSubmittedNotification = inngest.createFunction(
  {
    id: 'sendVoteSubmittedNotification',
    debounce: {
      key: 'event.data.voteSubmissionId',
      period: '1m',
      timeout: '3m',
    },
  },
  { event: voteSubmitted.name },
  async ({ event, step }) => {
    const { voteSubmissionId, processInstanceId } = voteSubmitted.schema.parse(
      event.data,
    );

    const processProfile = alias(profiles, 'process_profile');
    const voterProfile = alias(profiles, 'voter_profile');

    // Step 1: Get voter profile, process instance details, and phase data
    const voteData = await step.run('get-vote-data', async () => {
      const result = await db
        .select({
          voterProfileId: voterProfile.id,
          voterProfileType: voterProfile.type,
          processProfileName: processProfile.name,
          processProfileSlug: processProfile.slug,
          instanceId: processInstances.id,
          instanceData: processInstances.instanceData,
          currentStateId: processInstances.currentStateId,
        })
        .from(decisionsVoteSubmissions)
        .innerJoin(
          voterProfile,
          eq(decisionsVoteSubmissions.submittedByProfileId, voterProfile.id),
        )
        .innerJoin(
          processInstances,
          eq(decisionsVoteSubmissions.processInstanceId, processInstances.id),
        )
        .innerJoin(
          processProfile,
          eq(processInstances.profileId, processProfile.id),
        )
        .where(eq(decisionsVoteSubmissions.id, voteSubmissionId))
        .limit(1);

      const [row] = result;
      if (!row) {
        return undefined;
      }

      const { instanceId, instanceData, ...vote } = row;
      return {
        ...vote,
        phases: await getPhases({
          instance: { id: instanceId, instanceData },
        }),
      };
    });

    if (!voteData) {
      logger.info('No vote data found for submission', { voteSubmissionId });
      return;
    }

    // Ballot receipts confirm the member's own action, so they bypass the
    // notification-preference filter on purpose.
    // Step 2: One address for a person's vote; every admin for an org's.
    const recipients = selectEmailRecipients(
      await step.run('get-voter-recipients', async () =>
        listProfileRecipients({
          id: voteData.voterProfileId,
          type: voteData.voterProfileType,
        }),
      ),
    );

    if (recipients.length === 0) {
      logger.info('No email found for voter profile', {
        voterProfileId: voteData.voterProfileId,
      });
      return;
    }

    const decisionUrl = `${OPURLConfig('APP').ENV_URL}/decisions/${voteData.processProfileSlug}`;

    const nextSteps = getNextSteps(voteData.phases, voteData.currentStateId);

    // Step 3: Send notification email
    await step.run('send-email', async () => {
      try {
        const { errors } = await OPBatchSend(
          recipients.map((to) => ({
            to,
            subject: VoteSubmittedEmail.subject(voteData.processProfileName),
            component: () =>
              VoteSubmittedEmail({
                processTitle: voteData.processProfileName,
                decisionUrl,
                nextSteps,
              }),
          })),
        );

        if (errors.length > 0) {
          throw new Error(`Email send failed: ${JSON.stringify(errors)}`);
        }
      } catch (error) {
        logger.error('Failed to send vote submitted notification', {
          error,
          voteSubmissionId,
          processInstanceId,
        });
        throw error;
      }
    });

    return {
      message: 'Vote submitted notification sent',
    };
  },
);
