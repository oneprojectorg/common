import { and, db, eq, isNull } from '@op/db/client';
import type {
  ObjectsInStorage,
  ProcessInstance,
  Profile,
  Proposal,
} from '@op/db/schema';
import { ProposalStatus, Visibility, proposals } from '@op/db/schema';
import type { User } from '@op/supabase/lib';
import { checkPermission, permission } from 'access-zones';

import { NotFoundError } from '../../utils';
import { signStorageDownloadUrlOrNull } from '../../utils/signStorageDownloadUrl';
import { assertInstanceProfileAccess, getProfileAccessRoles } from '../access';
import { hasActiveModerationFlag } from '../moderation/moderationVisibility';
import { generateProposalHtml } from './generateProposalHtml';
import {
  type ProposalDocumentContent,
  getProposalDocumentsContent,
} from './getProposalDocumentsContent';
import { getProposalRelationshipData } from './getProposalRelationshipData';
import { resolvePhases } from './instancePhases';
import {
  type DecisionRolePermissions,
  decisionPermission,
  fromDecisionBitField,
} from './permissions';
import { isAnonymousAuthor } from './proposalAuthor';
import {
  hasDecisionAdminPermission,
  hasProposalContentEditPermission,
  resolveProposalContentEditAccess,
} from './proposalContentEditAccess';
import { type ProposalData, parseProposalData } from './proposalDataSchema';
import { isDevelopedEntry } from './proposalVisibility';
import { resolveProposalTemplate } from './resolveProposalTemplate';
import { isLastPhase } from './schemas/instanceData';
import { ProposalTemplateSchema } from './types';

type ProposalWithInstance = Proposal & { processInstance: ProcessInstance };

type ProposalAccess = { access: DecisionRolePermissions; isEditable: boolean };

type ProposalRolePermissions = {
  access: DecisionRolePermissions;
  canEditContent: boolean;
  isDecisionAdmin: boolean;
};

/** Attachment with signed URL for accessing the file */
type AttachmentWithUrl = {
  id: string;
  fileName: string;
  mimeType: string;
  fileSize: number | null;
  storageObject: ObjectsInStorage | null;
  url?: string;
};

/** Proposal attachment join record with nested attachment */
type ProposalAttachmentWithDetails = {
  id: string;
  proposalId: string;
  attachmentId: string;
  uploadedBy: string;
  attachment: AttachmentWithUrl | null;
};

export const getProposal = async ({
  profileId,
  user,
}: {
  profileId: string;
  user: User | undefined;
}): Promise<
  Omit<Proposal, 'proposalData'> & {
    proposalData: ProposalData;
    submittedBy: Profile & {
      avatarImage: ObjectsInStorage | null;
      isAnonymous: boolean;
    };
    processInstance: ProcessInstance;
    profile: Profile;
    commentsCount: number;
    likesCount: number;
    followersCount: number;
    proposalTemplate: ProposalTemplateSchema | null;
    documentContent: ProposalDocumentContent | undefined;
    htmlContent: Record<string, string> | undefined;
    attachments: ProposalAttachmentWithDetails[];
    isFlagged: boolean;
  }
> => {
  const proposal = await db.query.proposals.findFirst({
    // Moderation-detached (CSAM) proposals are treated as not-found even for
    // admins — same 404 the endpoint returns for a plain missing row.
    where: {
      RAW: (table) =>
        and(
          eq(table.profileId, profileId),
          isNull(table.moderationDetachedAt),
        )!,
    },
    with: {
      processInstance: true,
      submittedBy: {
        with: {
          avatarImage: true,
          profileUsers: {
            columns: {},
            with: { authUser: { columns: { isAnonymous: true } } },
          },
        },
      },
      profile: true,
      attachments: {
        with: {
          attachment: {
            with: {
              storageObject: true,
            },
          },
        },
      },
    },
  });

  if (!proposal) {
    throw new NotFoundError('Proposal', profileId);
  }

  // Reuse the resolved instance-profile roles (drive the instance-admin check
  // below) instead of re-fetching them per gate.
  const instanceRoles = await assertInstanceProfileAccess({
    user,
    instance: proposal.processInstance,
    profilePermissions: { decisions: permission.READ },
    orgFallbackPermissions: [
      { decisions: permission.READ },
      { decisions: permission.ADMIN },
    ],
  });

  // Draft, hidden, and flagged proposals are all restricted beyond plain
  // instance read access, and to the same axes of access (proposal-level
  // access and instance-admin). Resolve the caller's standing once and apply
  // the three gates together rather than re-checking per gate. NotFoundError
  // (never Unauthorized) throughout, so a restricted proposal's existence never
  // leaks. `isFlagged` also rides on the response so the owner/admin UI can
  // render the "Flagged" indicator.
  const isFlagged = await hasActiveModerationFlag('proposal', proposal.id);
  const isDraft = proposal.status === ProposalStatus.DRAFT;
  const isHidden = proposal.visibility === Visibility.HIDDEN;

  if (isDraft || isHidden || isFlagged) {
    // Proposal-level access = the creator + invited collaborators (a
    // profileUsers record on the proposal's own profile). Only fetched for a
    // restricted proposal — a plain visible proposal never needs it.
    const proposalRoles = await getProfileAccessRoles({
      user,
      profileId: proposal.profileId,
    });
    const hasProposalAccess = proposalRoles.length > 0;
    const isInstanceAdmin = checkPermission(
      { profile: permission.ADMIN },
      instanceRoles,
    );

    // Hidden and flagged proposals are visible to proposal-level access OR
    // instance admins. A draft reaches an admin only as a developed entry, so
    // the admin sees which sources already have one.
    const visibleToCaller =
      hasProposalAccess ||
      (isInstanceAdmin &&
        (!isDraft || (await isProposalDevelopedEntry(proposal.id))));
    if (!visibleToCaller) {
      throw new NotFoundError('Proposal', profileId);
    }
  }

  const proposalTemplate = await resolveProposalTemplate(
    proposal.processInstance.instanceData,
    proposal.processInstance.processId,
    proposal.formSchemaId,
  );
  const parsedProposalData = parseProposalData(proposal.proposalData);
  const collaborationDocVersionId =
    proposal.status === ProposalStatus.DRAFT
      ? undefined
      : parsedProposalData.collaborationDocVersionId;

  // Run engagement counts and document fetch in parallel
  const [engagementCounts, documentContentMap] = await Promise.all([
    getProposalEngagementCounts(proposal.profileId),

    // Fetch document content. Mark a failed fetch as 'unavailable' rather
    // than throwing: the proposal (title, budget, attachments) still renders
    // while the client polls for the document and only shows a "content not
    // found" state after a bounded wait — a still-syncing doc shouldn't flash
    // an error.
    getProposalDocumentsContent(
      [
        {
          id: proposal.id,
          proposalData: proposal.proposalData,
          proposalTemplate,
          collaborationDocVersionId,
        },
      ],
      { onFetchError: 'unavailable' },
    ),
  ]);

  // Generate signed URLs for attachments
  let attachmentsWithUrls = proposal.attachments ?? [];

  if (attachmentsWithUrls.length > 0) {
    attachmentsWithUrls = await Promise.all(
      attachmentsWithUrls.map(async (pa) => {
        const storagePath = pa.attachment?.storageObject?.name;
        if (!storagePath) {
          return pa;
        }

        const url =
          (await signStorageDownloadUrlOrNull({
            storagePath,
            ttlSeconds: 60 * 60 * 24,
          })) ?? undefined;

        return {
          ...pa,
          attachment: pa.attachment ? { ...pa.attachment, url } : pa.attachment,
        };
      }),
    );
  }

  const documentContent = documentContentMap.get(proposal.id);

  let htmlContent: Record<string, string> | undefined;
  if (documentContent?.type === 'json') {
    htmlContent = generateProposalHtml(documentContent.fragments);
  } else if (documentContent?.type === 'html') {
    // Legacy HTML from proposalData.description — trusted content from our DB
    htmlContent = {
      default: documentContent.content,
    };
  }

  const { profileUsers, ...submittedByProfile } = proposal.submittedBy;

  return {
    ...proposal,
    submittedBy: {
      ...submittedByProfile,
      isAnonymous: isAnonymousAuthor(profileUsers),
    },
    proposalData: parsedProposalData,
    proposalTemplate,
    ...engagementCounts,
    documentContent,
    htmlContent,
    attachments: attachmentsWithUrls,
    isFlagged,
  };
};

/**
 * The detail page's counts, through the same reader the cards use. Drops that
 * reader's viewer state: this read has no viewer, and `false` would claim
 * "not liked" where the honest answer is "not asked".
 */
async function getProposalEngagementCounts(profileId: string | null) {
  if (!profileId) {
    return { commentsCount: 0, likesCount: 0, followersCount: 0 };
  }

  const relationshipData = await getProposalRelationshipData({
    profileIds: [profileId],
  });
  const counts = relationshipData.get(profileId);

  return {
    commentsCount: counts?.commentsCount ?? 0,
    likesCount: counts?.likesCount ?? 0,
    followersCount: counts?.followersCount ?? 0,
  };
}

/** The caller's permissions on a proposal, and whether they may edit its content now. */
export const getProposalAccess = async ({
  user,
  proposal,
}: {
  user: User | undefined;
  proposal: ProposalWithInstance;
}): Promise<ProposalAccess> => {
  const { access, canEditContent, isDecisionAdmin } =
    await getPermissionsOnProposal({ user, proposal });

  // Skips the phase load for a caller who may never edit.
  if (!canEditContent) {
    return { access, isEditable: false };
  }

  const instance = await resolvePhases({ instance: proposal.processInstance });

  // `updateProposal` refuses every edit in the results phase before its gate.
  if (isLastPhase(instance.currentStateId, instance.phases)) {
    return { access, isEditable: false };
  }

  const contentEditAccess = await resolveProposalContentEditAccess({
    canEditContent,
    isDecisionAdmin,
    proposal,
    instance,
  });

  return { access, isEditable: contentEditAccess === 'allowed' };
};

/** What the caller may do on a proposal by role alone. */
const getPermissionsOnProposal = async ({
  user,
  proposal,
}: {
  user: User | undefined;
  proposal: ProposalWithInstance;
}): Promise<ProposalRolePermissions> => {
  const roles = await getProfileAccessRoles({
    user,
    profileId: proposal.profileId,
  });

  // Compute decision access from combined role bitfields
  const combinedDecisionBits = roles.reduce(
    (bits, role) => bits | (role.access.decisions ?? 0),
    0,
  );
  const access = fromDecisionBitField(combinedDecisionBits);

  // Fold profile-level admin into the access.admin field
  const isProfileAdmin = checkPermission({ profile: permission.ADMIN }, roles);
  if (isProfileAdmin) {
    access.admin = true;
  }

  if (!proposal.processInstance.profileId) {
    return { access, canEditContent: false, isDecisionAdmin: false };
  }

  // The comment / post-write gate in `assertPostWriteAccess` walks proposal
  // targets up to the parent decision via `resolvePostRoots` and admits
  // `{ profile: ADMIN }` OR `{ decisions: SUBMIT_PROPOSALS }` on the decision
  // profile — bits that live on `profileUsers` for the *decision* profile,
  // not the proposal profile. Mirror that OR on `access.submitProposals` so
  // the frontend can mirror the server gate and hide the comment box only
  // for callers who'd be rejected on submit. Leave the other `access` bits
  // on proposal-profile roles.
  const decisionRoles = await getProfileAccessRoles({
    user,
    profileId: proposal.processInstance.profileId,
  });
  if (
    checkPermission(
      [
        { profile: permission.ADMIN },
        { decisions: decisionPermission.SUBMIT_PROPOSALS },
      ],
      decisionRoles,
    )
  ) {
    access.submitProposals = true;
  }

  return {
    access,
    canEditContent: hasProposalContentEditPermission({
      proposalRoles: roles,
      instanceRoles: decisionRoles,
    }),
    isDecisionAdmin: hasDecisionAdminPermission({
      instanceRoles: decisionRoles,
    }),
  };
};

async function isProposalDevelopedEntry(proposalId: string): Promise<boolean> {
  const [entry] = await db
    .select({ id: proposals.id })
    .from(proposals)
    .where(and(eq(proposals.id, proposalId), isDevelopedEntry(proposals)))
    .limit(1);
  return entry !== undefined;
}
