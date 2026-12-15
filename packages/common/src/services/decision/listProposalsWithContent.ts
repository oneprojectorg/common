import { EXPORT_MAX_ROWS, proposalExportScopeSchema } from '@op/core/decisions';
import { db, eq } from '@op/db/client';
import { processInstances } from '@op/db/schema';
import type { User } from '@op/supabase/lib';
import { permission } from 'access-zones';
import { z } from 'zod';

import { NotFoundError } from '../../utils';
import { type Paginated, paginationInput } from '../../utils/pagination';
import { assertProfileAccess } from '../assert';
import { formatCustomFieldValue } from './exports/generateProposalsCsv';
import { getProposalExportScopeFilter } from './exports/getProposalExportScopeFilter';
import {
  type ReviewPhaseForExport,
  type SubmittedReviewAnswers,
  listReviewAnswersForExport,
} from './exports/listReviewAnswersForExport';
import { generateProposalHtml } from './generateProposalHtml';
import type { ProposalDocumentContent } from './getProposalDocumentsContent';
import { getSourcesByDevelopedProposal } from './getSourcesByDevelopedProposal';
import { listProposals } from './listProposals';
import { getSchemaFieldTitle } from './proposalDataSchema';
import {
  type ProposalAttachment,
  type ProposalWithSources,
  proposalAttachmentSchema,
} from './schemas/proposal';

export const listProposalsWithContentInputSchema = z
  .object({
    processInstanceId: z.uuid(),
    scope: proposalExportScopeSchema,
    /** Each proposal carries the proposals it was developed from. */
    includeSources: z.boolean().optional(),
    /** Each source carries its submitted reviews. Read only with `includeSources`. */
    includeReviews: z.boolean().optional(),
  })
  .extend(paginationInput('lg').shape);

type ListedProposal = Awaited<
  ReturnType<typeof listProposals>
>['items'][number];

export type ListProposalsWithContentInput = z.infer<
  typeof listProposalsWithContentInputSchema
>;

/**
 * The proposals an export scope covers, each with its body as HTML and its
 * attachments, for an admin to read in full. The scope, the sources and the
 * review answers read the same rows as the CSV export.
 */
export const listProposalsWithContent = async ({
  input,
  user,
}: {
  input: ListProposalsWithContentInput;
  user: User;
}): Promise<Paginated<ProposalWithSources>> => {
  const [instance] = await db
    .select({ profileId: processInstances.profileId })
    .from(processInstances)
    .where(eq(processInstances.id, input.processInstanceId))
    .limit(1);

  if (!instance?.profileId) {
    throw new NotFoundError('Process instance', input.processInstanceId);
  }

  await assertProfileAccess({
    user,
    profileId: instance.profileId,
    permissions: [{ decisions: permission.ADMIN }],
  });

  // The `process` scope reads at most as many ids as a CSV export, and the
  // cursor then pages through them.
  const { phaseId, proposalIds } = await getProposalExportScopeFilter({
    processInstanceId: input.processInstanceId,
    scope: input.scope,
    limit: EXPORT_MAX_ROWS,
  });

  // The admin check above stands in for the list's own, so the list covers
  // the same proposals as the CSV export.
  const page = await listProposals({
    input: {
      processInstanceId: input.processInstanceId,
      phaseId,
      proposalIds,
      limit: input.limit,
      cursor: input.cursor,
      skipAccessCheck: true,
      includeDocumentContent: true,
    },
    user,
  });

  const pageProposalIds = page.items.map((proposal) => proposal.id);
  const sourcesByProposalId = input.includeSources
    ? await getSourcesByDevelopedProposal({
        processInstanceId: input.processInstanceId,
        developedProposalIds: pageProposalIds,
      })
    : new Map<string, { id: string }[]>();
  const sourceIds = [
    ...new Set(
      [...sourcesByProposalId.values()].flat().map((source) => source.id),
    ),
  ];

  const [attachmentsByProposalId, sourceProposals, reviewAnswers] =
    await Promise.all([
      getAttachmentsByProposalId([...pageProposalIds, ...sourceIds]),
      listSourceProposals({
        processInstanceId: input.processInstanceId,
        sourceIds,
        user,
      }),
      input.includeReviews && sourceIds.length > 0
        ? listReviewAnswersForExport({
            processInstanceId: input.processInstanceId,
            proposalIds: sourceIds,
          })
        : undefined,
    ]);

  const withContent = ({ documentContent, ...proposal }: ListedProposal) => ({
    ...proposal,
    htmlContent: getProposalHtmlContent(documentContent),
    attachments: attachmentsByProposalId.get(proposal.id) ?? [],
  });

  const getSources = (proposalId: string) =>
    // A source merged into another proposal is left out of every proposal
    // list, so the read by id does not return it.
    (sourcesByProposalId.get(proposalId) ?? []).flatMap((source) => {
      const sourceProposal = sourceProposals.get(source.id);
      if (!sourceProposal) {
        return [];
      }
      return [
        {
          proposal: withContent(sourceProposal),
          reviews: reviewAnswers
            ? formatReviews({
                reviews: reviewAnswers.reviewsByProposalId.get(source.id) ?? [],
                reviewPhases: reviewAnswers.phases,
              })
            : undefined,
        },
      ];
    });

  return {
    items: page.items.map((proposal) =>
      input.includeSources
        ? { ...withContent(proposal), sources: getSources(proposal.id) }
        : withContent(proposal),
    ),
    next: page.next,
  };
};

// Reads by id, so a source from an earlier phase is included.
async function listSourceProposals({
  processInstanceId,
  sourceIds,
  user,
}: {
  processInstanceId: string;
  sourceIds: string[];
  user: User;
}): Promise<Map<string, ListedProposal>> {
  if (sourceIds.length === 0) {
    return new Map();
  }
  const { items } = await listProposals({
    input: {
      processInstanceId,
      proposalIds: sourceIds,
      limit: sourceIds.length,
      skipAccessCheck: true,
      includeDocumentContent: true,
    },
    user,
  });
  return new Map(items.map((proposal) => [proposal.id, proposal]));
}

// Without the reviewer: a printed page can travel further than the CSV.
function formatReviews({
  reviews,
  reviewPhases,
}: {
  reviews: SubmittedReviewAnswers[];
  reviewPhases: ReviewPhaseForExport[];
}) {
  return reviews.flatMap((review) => {
    const phase = reviewPhases.find(
      ({ phaseId }) => phaseId === review.phaseId,
    );
    if (!phase) {
      return [];
    }
    const properties = phase.rubricTemplate.properties ?? {};
    const answers = phase.fieldKeys.flatMap((fieldKey) => {
      const answer = formatCustomFieldValue(
        review.answers[fieldKey],
        properties[fieldKey],
      );
      return answer === ''
        ? []
        : [
            {
              question: getSchemaFieldTitle(properties[fieldKey], fieldKey),
              answer,
            },
          ];
    });
    return [{ phaseName: phase.name, answers }];
  });
}

function getProposalHtmlContent(
  documentContent: ProposalDocumentContent | undefined,
): Record<string, string> | undefined {
  if (documentContent?.type === 'json') {
    return generateProposalHtml(documentContent.fragments);
  }
  if (documentContent?.type === 'html') {
    // Legacy proposals keep their HTML under one key; the client renders it as is.
    return { default: documentContent.content };
  }
  return undefined;
}

// Without signed URLs: a printed page shows each file's name and size, and a
// download link in a saved PDF would expire.
async function getAttachmentsByProposalId(proposalIds: string[]) {
  const attachmentsByProposalId = new Map<string, ProposalAttachment[]>();

  if (proposalIds.length === 0) {
    return attachmentsByProposalId;
  }

  const rows = await db.query.proposalAttachments.findMany({
    where: { proposalId: { in: proposalIds } },
    with: { attachment: true },
    orderBy: { createdAt: 'asc' },
  });

  for (const row of rows) {
    const attachment = proposalAttachmentSchema.parse(row);
    const attachments = attachmentsByProposalId.get(row.proposalId) ?? [];
    attachments.push(attachment);
    attachmentsByProposalId.set(row.proposalId, attachments);
  }

  return attachmentsByProposalId;
}
