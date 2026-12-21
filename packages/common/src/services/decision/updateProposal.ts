import { invalidateCachedDocumentFragments } from '@op/collab';
import { and, db, eq, isNull } from '@op/db/client';
import {
  CollaborationDocumentVersionKind,
  ProposalReviewRequestState,
  ProposalStatus,
  type Visibility,
  profiles,
  proposalReviewAssignments,
  proposalReviewRequests,
  proposals,
} from '@op/db/schema';
import { logger } from '@op/logging';
import type { User } from '@op/supabase/lib';
import { waitUntil } from '@vercel/functions';
import { checkPermission, permission } from 'access-zones';

import {
  CommonError,
  NotFoundError,
  UnauthorizedError,
  ValidationError,
} from '../../utils';
import { getProfileAccessRoles } from '../access';
import { assertUserByAuthId } from '../assert';
import { withBoundaryCategoryLabel } from './boundaryCategory';
import {
  type ProposalVersionData,
  createProposalVersion,
} from './createProposalVersion';
import { createTipTapProposalVersion } from './createTipTapProposalVersion';
import { flushProposalDocument } from './flushProposalDocument';
import { getCollaborationBackend } from './getCollaborationBackend';
import { getProposalFragmentNames } from './getProposalFragmentNames';
import { getPhases } from './instancePhases';
import { isDevelopWindowOpen } from './isDevelopWindowOpen';
import type {
  CheckpointVersion,
  ProposalData,
  ProposalDataInput,
} from './proposalDataSchema';
import { parseProposalData } from './proposalDataSchema';
import { reconcileReviewAssignments } from './reconcileReviewAssignments';
import { resolveProposalFormSchema } from './resolveProposalFormSchema';
import { type PhaseInstanceData, isLastPhase } from './schemas/instanceData';
import { setProposalCategories } from './setProposalCategories';
import { syncProposalProfileLocation } from './syncProposalProfileLocation';
import type { FormJsonSchema } from './types';
import { isPostSubmissionEditingAllowed } from './utils/phaseSettings';
import { validateProposalAgainstTemplate } from './validateProposalAgainstTemplate';

export interface UpdateProposalInput {
  title?: string;
  proposalData?: ProposalDataInput;
  status?: ProposalStatus;
  visibility?: Visibility;
  checkpointVersion?: CheckpointVersion;
}

export const updateProposal = async ({
  proposalId,
  data,
  user,
}: {
  proposalId: string;
  data: UpdateProposalInput;
  user: User;
}) => {
  const dbUser = await assertUserByAuthId(user.id);

  if (!dbUser.profileId) {
    throw new UnauthorizedError('User must have an active profile');
  }

  // Check if proposal exists and user has permission to update it.
  // Moderation-detached (CSAM) rows return 404 identically to a missing row —
  // even the original author cannot edit their way back to a takedown.
  const existingProposal = await db.query.proposals.findFirst({
    where: {
      RAW: (table) =>
        and(eq(table.id, proposalId), isNull(table.moderationDetachedAt))!,
    },
    with: {
      processInstance: true,
      profile: true,
    },
  });

  if (!existingProposal) {
    throw new NotFoundError('Proposal', proposalId);
  }

  const processInstance = existingProposal.processInstance;

  // Reject updates when the instance is in the final (results) phase
  const instancePhases = await getPhases({ instance: processInstance });
  if (isLastPhase(processInstance.currentStateId, instancePhases)) {
    throw new ValidationError(
      'Proposals cannot be edited during the results phase',
    );
  }

  await assertProposalUpdateAccess({
    user,
    data,
    proposal: existingProposal,
    processInstance,
    instancePhases,
  });

  // A proposal's collaboration document is minted once, in `createProposal`.
  // The update replaces `proposalData` instead of merging it, so a payload that
  // changes or drops the id would repoint or unbind the document. Refuse it.
  if (data.proposalData) {
    const storedCollaborationDocId = parseProposalData(
      existingProposal.proposalData,
    ).collaborationDocId;

    if (data.proposalData.collaborationDocId !== storedCollaborationDocId) {
      throw new ValidationError(
        'The collaboration document of a proposal cannot be changed',
      );
    }
  }

  const isDraft = existingProposal.status === ProposalStatus.DRAFT;
  const formSchema =
    isDraft || !(data.proposalData || data.checkpointVersion)
      ? null
      : await resolveProposalFormSchema(
          processInstance.instanceData,
          processInstance.processId,
          existingProposal.formSchemaId,
        );

  // Validate proposal data against template schema when updating non-draft proposals.
  // Drafts are inherently incomplete — validation is enforced on submission.
  if (data.proposalData && !isDraft) {
    if (formSchema) {
      if (!processInstance.profileId) {
        throw new NotFoundError('Decision profile');
      }
      await validateProposalAgainstTemplate(
        formSchema,
        data.proposalData,
        data.title ?? existingProposal.profile.name,
        { profileId: processInstance.profileId },
      );
    }
  }

  // An edit of a submitted proposal saves its document as a new version:
  // ours inside the transaction, a TipTap one before it.
  let versionedDocId: string | null = null;
  let tipTapVersionData: ProposalVersionData | null = null;
  if (data.checkpointVersion && !isDraft) {
    const parsed = parseProposalData(existingProposal.proposalData);
    const collaborationDocId = parsed.collaborationDocId;
    if (!collaborationDocId) {
      throw new ValidationError('Proposal is missing a collaboration document');
    }
    if ((await getCollaborationBackend(collaborationDocId)) === 'hocuspocus') {
      versionedDocId = collaborationDocId;
      await flushProposalDocument(collaborationDocId);
    } else {
      tipTapVersionData = await createCheckpointVersion({
        collaborationDocId,
        previousVersionId: parsed.collaborationDocVersionId,
        formSchema,
      });
    }
  }

  const {
    title: nextTitle,
    checkpointVersion: _checkpointVersion,
    ...proposalFields
  } = data;

  const updatedProposal = await db.transaction(async (tx) => {
    const versionData = versionedDocId
      ? await createProposalVersion({
          tx,
          collaborationDocId: versionedDocId,
          kind: CollaborationDocumentVersionKind.UPDATED,
          createdByProfileId: dbUser.profileId,
          formSchema,
        })
      : tipTapVersionData;

    // Resolve the full category set (manual selections plus the location's
    // council district) once, so it persists to BOTH proposalData.category (the
    // read/display source) and the proposalCategories junction (the filter
    // source) — keeping them in sync, as createProposal already does. Without a
    // decision profile we can't scope the boundary lookup, so the manual
    // category set passes through untouched.
    const categoryLabels =
      data.proposalData && processInstance.profileId
        ? await withBoundaryCategoryLabel(
            parseProposalData(data.proposalData).category,
            data.proposalData,
            { profileId: processInstance.profileId },
          )
        : data.proposalData
          ? parseProposalData(data.proposalData).category
          : null;

    // The version keys have one writer: a payload keeps the stored ones,
    // unless this update saved a new version.
    const baseProposalData = proposalFields.proposalData
      ? {
          ...withoutVersionKeys(proposalFields.proposalData),
          ...getVersionKeys(existingProposal.proposalData),
          ...versionData,
        }
      : versionData
        ? {
            ...(existingProposal.proposalData as Record<string, unknown>),
            ...versionData,
          }
        : undefined;

    const proposalDataWithCategory =
      baseProposalData && categoryLabels
        ? {
            ...baseProposalData,
            category: categoryLabels.length > 0 ? categoryLabels : undefined,
          }
        : baseProposalData;

    const [updatedProposalRow] = await tx
      .update(proposals)
      .set({
        ...proposalFields,
        ...(proposalDataWithCategory
          ? { proposalData: proposalDataWithCategory }
          : {}),
        lastEditedByProfileId: dbUser.profileId,
        updatedAt: new Date().toISOString(),
      })
      .where(eq(proposals.id, proposalId))
      .returning();

    if (!updatedProposalRow) {
      throw new CommonError('Failed to update proposal');
    }

    // Keep the profile's location relation in sync whenever proposalData is
    // written; status/visibility-only updates leave it untouched.
    if (proposalDataWithCategory) {
      await syncProposalProfileLocation(
        tx,
        existingProposal.profileId,
        proposalDataWithCategory,
      );
    }

    if (nextTitle !== undefined) {
      await tx
        .update(profiles)
        .set({
          name: nextTitle,
          updatedAt: new Date().toISOString(),
        })
        .where(eq(profiles.id, existingProposal.profileId));
    }

    // Mirror the resolved category set (manual + district) into the junction.
    if (categoryLabels) {
      await setProposalCategories({ tx, proposalId, labels: categoryLabels });
      // Reconcile this proposal's by-category assignments in the same tx so a
      // category change can't commit and leave stale assignments behind:
      // add reviewers for new categories, prune pending for dropped ones.
      await reconcileReviewAssignments({
        db: tx,
        instanceId: processInstance.id,
        affected: { proposalIds: [proposalId] },
      });
    }

    const proposal = await tx.query.proposals.findFirst({
      where: { id: updatedProposalRow.id },
      with: { profile: true },
    });

    if (!proposal) {
      throw new CommonError('Failed to update proposal');
    }

    return proposal;
  });

  // When a checkpoint mints a new TipTap version, evict the prior version's
  // cached fragments. Best-effort and non-blocking.
  if (tipTapVersionData !== null) {
    const priorData = parseProposalData(existingProposal.proposalData);
    const priorVersionId = priorData.collaborationDocVersionId;
    if (typeof priorVersionId === 'number' && priorData.collaborationDocId) {
      const fragmentNames = formSchema
        ? getProposalFragmentNames(formSchema)
        : ['default'];
      waitUntil(
        invalidateCachedDocumentFragments({
          docId: priorData.collaborationDocId,
          versionId: priorVersionId,
          fragmentNames,
        }),
      );
    }
  }

  return updatedProposal;
};

export async function assertProposalUpdateAccess({
  user,
  data,
  proposal,
  processInstance,
  instancePhases,
}: {
  user: User;
  data: UpdateProposalInput;
  proposal: { id: string; profileId: string; status: string | null };
  processInstance: {
    id: string;
    profileId: string | null;
    currentStateId: string | null;
    instanceData: unknown;
  };
  instancePhases: readonly PhaseInstanceData[];
}): Promise<void> {
  if (!processInstance.profileId) {
    throw new UnauthorizedError("You don't have access to do this");
  }

  const instanceRoles = await getProfileAccessRoles({
    user: { id: user.id },
    profileId: processInstance.profileId,
  });

  if (data.status || data.visibility) {
    if (!checkPermission({ decisions: permission.ADMIN }, instanceRoles)) {
      throw new UnauthorizedError("You don't have access to do this");
    }
    return;
  }

  const proposalRoles = await getProfileAccessRoles({
    user: { id: user.id },
    profileId: proposal.profileId,
  });

  if (
    !checkPermission({ profile: permission.UPDATE }, proposalRoles) &&
    !checkPermission({ decisions: permission.UPDATE }, instanceRoles)
  ) {
    throw new UnauthorizedError("You don't have access to do this");
  }

  if (
    proposal.status === ProposalStatus.DRAFT ||
    isPostSubmissionEditingAllowed({
      phases: instancePhases,
      currentPhaseId: processInstance.currentStateId,
    })
  ) {
    return;
  }

  const isInstanceAdmin = checkPermission(
    [{ profile: permission.ADMIN }, { decisions: permission.ADMIN }],
    instanceRoles,
  );

  if (isInstanceAdmin) {
    return;
  }

  // An advanced entry stays editable until the develop window closes.
  const instance = { ...processInstance, phases: instancePhases };
  if (await isDevelopWindowOpen({ instance })) {
    return;
  }

  // An open revision request is itself the invitation to edit, and the editor
  // autosaves system fields through here on the way to `resubmit`.
  if (!(await hasOpenRevisionRequest(proposal.id))) {
    throw new UnauthorizedError('Editing proposals is closed for this phase');
  }
}

async function hasOpenRevisionRequest(proposalId: string): Promise<boolean> {
  const [openRequest] = await db
    .select({ id: proposalReviewRequests.id })
    .from(proposalReviewRequests)
    .innerJoin(
      proposalReviewAssignments,
      eq(proposalReviewRequests.assignmentId, proposalReviewAssignments.id),
    )
    .where(
      and(
        eq(proposalReviewAssignments.proposalId, proposalId),
        eq(proposalReviewRequests.state, ProposalReviewRequestState.REQUESTED),
      ),
    )
    .limit(1);

  return openRequest !== undefined;
}

async function createCheckpointVersion({
  collaborationDocId,
  previousVersionId,
  formSchema,
}: {
  collaborationDocId: string;
  previousVersionId: number | string | undefined;
  formSchema: FormJsonSchema | null;
}): Promise<ProposalVersionData | null> {
  const latestVersion = await createTipTapProposalVersion({
    collaborationDocId,
    input: { name: 'Updated' },
    formSchema,
  }).catch((error: unknown) => {
    logger.error('[updateProposal] Failed to create TipTap version', {
      collaborationDocId,
      error,
    });
    return null;
  });

  if (
    latestVersion != null &&
    latestVersion.collaborationDocVersionId !== previousVersionId
  ) {
    return latestVersion;
  }

  return null;
}

function withoutVersionKeys(
  proposalData: ProposalDataInput,
): Omit<ProposalDataInput, 'collaborationDocVersionId' | 'formData'> {
  const {
    collaborationDocVersionId: _collaborationDocVersionId,
    formData: _formData,
    ...rest
  } = proposalData;
  return rest;
}

function getVersionKeys(
  proposalData: unknown,
): Pick<ProposalData, 'collaborationDocVersionId' | 'formData'> {
  const { collaborationDocVersionId, formData } =
    parseProposalData(proposalData);
  return {
    ...(collaborationDocVersionId !== undefined && {
      collaborationDocVersionId,
    }),
    ...(formData !== undefined && { formData }),
  };
}
