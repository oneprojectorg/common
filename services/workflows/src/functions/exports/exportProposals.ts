import {
  NotFoundError,
  assertUserByAuthId,
  exportFileName,
  exportFilePath,
  exportStatusCacheKey,
  listDevelopedProposalSourcesForExport,
  listProposalsForExport,
  listReviewAnswersForExport,
  listReviewedProposalIdsForExport,
  generateProposalsCsv,
  uploadExportFile,
} from '@op/common';
import { Channels } from '@op/common/realtime';
import { OPURLConfig } from '@op/core';
import { db } from '@op/db/client';
import { Events, inngest } from '@op/events';

import { runExportJob } from './runExportJob';

const { proposalExportRequested } = Events;

export const exportProposals = inngest.createFunction(
  {
    id: 'exportProposals',
  },
  { event: proposalExportRequested.name },
  async ({ event, step }) => {
    // Validate event data
    const { exportId, processInstanceId, userId, format, reviewFields } =
      proposalExportRequested.schema.parse(event.data);

    return runExportJob({
      step,
      exportId,
      cacheKey: exportStatusCacheKey(exportId),
      channel: Channels.proposalExport(exportId),
      // A record missing any of these fails its first read.
      seed: { processInstanceId, userId, format },
      produce: async () => {
        // One step so the rows never enter Inngest state.
        const { content, extension, mimeType, rowCount, total, truncated } =
          await step.run('fetch-and-generate-file', async () => {
            if (format !== 'csv') {
              throw new Error(`Unsupported format: ${format}`);
            }

            await assertUserByAuthId(userId);

            const processInstance = await db.query.processInstances.findFirst({
              where: { id: processInstanceId },
              columns: {},
              with: { profile: { columns: { slug: true } } },
            });
            const processProfileSlug = processInstance?.profile?.slug;
            if (!processProfileSlug) {
              throw new NotFoundError('Process profile', processInstanceId);
            }
            const appUrl = OPURLConfig('APP').ENV_URL;

            // Unfiltered on purpose: every non-draft proposal in the current
            // phase, so every admin gets the same file.
            const { proposals, total, truncated } =
              await listProposalsForExport({
                processInstanceId,
                userId,
              });

            const sourcesByProposalId =
              await listDevelopedProposalSourcesForExport({
                processInstanceId,
                proposalIds: proposals.map((proposal) => proposal.id),
              });

            // A developed proposal also carries the reviews of its sources.
            const reviewedProposalIdsByProposalId = new Map(
              proposals.map((proposal) => [
                proposal.id,
                [
                  proposal.id,
                  ...(sourcesByProposalId.get(proposal.id) ?? []).map(
                    (source) => source.id,
                  ),
                ],
              ]),
            );
            const [reviewAnswers, reviewedProposalIds] = await Promise.all([
              listReviewAnswersForExport({
                processInstanceId,
                reviewedProposalIdsByProposalId,
                reviewFields,
              }),
              listReviewedProposalIdsForExport({
                processInstanceId,
                proposalIds: [
                  ...new Set(
                    [...reviewedProposalIdsByProposalId.values()].flat(),
                  ),
                ],
              }),
            ]);
            const proposalUrlPrefix = `${appUrl}/decisions/${processProfileSlug}/proposal`;

            return {
              content: await generateProposalsCsv({
                proposals,
                reviewAnswers,
                sourcesByProposalId,
                reviewedProposalIds,
                getProposalUrl: (proposalProfileId) =>
                  `${proposalUrlPrefix}/${proposalProfileId}`,
                getProposalReviewsUrl: (proposalProfileId) =>
                  `${proposalUrlPrefix}/${proposalProfileId}/reviews`,
              }),
              extension: 'csv',
              mimeType: 'text/csv',
              rowCount: proposals.length,
              total,
              truncated,
            };
          });

        const completion = await step.run('upload-to-storage', async () => {
          const fileName = exportFileName(extension);

          const { signedUrl, urlExpiresAt } = await uploadExportFile({
            filePath: exportFilePath(processInstanceId, fileName),
            fileName,
            content,
            mimeType,
          });

          return { fileName, signedUrl, urlExpiresAt };
        });

        return { ...completion, rowCount, total, truncated };
      },
    });
  },
);
