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
import { listProposals } from './listProposals';
import { parseProposalData } from './proposalDataSchema';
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

  const { phaseId, proposalIds } = await getProposalExportScopeFilter({
    processInstanceId: input.processInstanceId,
    scope: input.scope,
    limit: EXPORT_MAX_ROWS,
  });

  // The admin check above replaces the list's own access check.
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

  const proposalWithUnloadedDocument = page.items.find(
    (proposal) =>
      parseProposalData(proposal.proposalData).collaborationDocId &&
      !proposal.documentContent,
  );
  if (proposalWithUnloadedDocument) {
    throw new NotFoundError(
      'Proposal document',
      proposalWithUnloadedDocument.id,
      `The document of proposal '${proposalWithUnloadedDocument.id}' did not load.`,
    );
  }

  const attachmentsByProposalId = await getAttachmentsByProposalId(
    page.items.map((proposal) => proposal.id),
  );

  return {
    items: page.items.map(({ documentContent, ...proposal }) => ({
      ...proposal,
      htmlContent:
        documentContent?.type === 'json'
          ? generateProposalHtml(documentContent.fragments)
          : undefined,
      attachments: attachmentsByProposalId.get(proposal.id) ?? [],
    })),
    next: page.next,
  };
};

// No signed URLs: a download link in a saved PDF would expire.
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
