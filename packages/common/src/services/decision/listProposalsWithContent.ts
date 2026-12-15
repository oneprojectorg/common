import { EXPORT_MAX_ROWS, proposalExportScopeSchema } from '@op/core/decisions';
import { db, eq } from '@op/db/client';
import { processInstances } from '@op/db/schema';
import type { User } from '@op/supabase/lib';
import { permission } from 'access-zones';
import { z } from 'zod';

import { NotFoundError } from '../../utils';
import { type Paginated, paginationInput } from '../../utils/pagination';
import { assertProfileAccess } from '../assert';
import { getProposalExportScopeFilter } from './exports/getProposalExportScopeFilter';
import { generateProposalHtml } from './generateProposalHtml';
import type { ProposalDocumentContent } from './getProposalDocumentsContent';
import { listProposals } from './listProposals';
import {
  type Proposal,
  type ProposalAttachment,
  proposalAttachmentSchema,
} from './schemas/proposal';

export const listProposalsWithContentInputSchema = z
  .object({
    processInstanceId: z.uuid(),
    scope: proposalExportScopeSchema,
  })
  .extend(paginationInput('lg').shape);

export type ListProposalsWithContentInput = z.infer<
  typeof listProposalsWithContentInputSchema
>;

/**
 * The proposals an export scope covers, each with its body as HTML and its
 * attachments, for an admin to read in full. The scope reads the same
 * proposals as the CSV export.
 */
export const listProposalsWithContent = async ({
  input,
  user,
}: {
  input: ListProposalsWithContentInput;
  user: User;
}): Promise<Paginated<Proposal>> => {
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

  const attachmentsByProposalId = await getAttachmentsByProposalId(
    page.items.map((proposal) => proposal.id),
  );

  return {
    items: page.items.map(({ documentContent, ...proposal }) => ({
      ...proposal,
      htmlContent: getProposalHtmlContent(documentContent),
      attachments: attachmentsByProposalId.get(proposal.id) ?? [],
    })),
    next: page.next,
  };
};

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
