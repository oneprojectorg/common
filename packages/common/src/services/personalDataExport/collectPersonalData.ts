import { and, asc, db, eq, inArray, isNull, or } from '@op/db/client';
import {
  attachments,
  customFormSubmissions,
  individuals,
  postReactions,
  posts,
  processInstances,
  ProposalStatus,
  profiles,
  proposals,
  users,
} from '@op/db/schema';
import { logger } from '@op/logging';
import pMap from 'p-map';

import { NotFoundError } from '../../utils';
import { getProposalDocumentsContent } from '../decision/getProposalDocumentsContent';
import { parseProposalData } from '../decision/proposalDataSchema';
import { buildProposalListPreview } from '../decision/proposalListPreview';
import { resolveProposalTemplate } from '../decision/resolveProposalTemplate';
import {
  PERSONAL_DATA_EXPORT_MAX_ROWS_PER_SECTION,
  PERSONAL_DATA_EXPORT_TEMPLATE_CONCURRENCY,
} from './constants';
import type { PersonalDataExportSection } from './schemas';

// Personal profile only: org profiles are shared, so their rows have no
// single author.
export const collectPersonalData = async ({
  authUserId,
}: {
  authUserId: string;
}) => {
  const exportedAt = new Date().toISOString();

  const [account] = await db
    .select({
      profileId: users.profileId,
      name: users.name,
      username: users.username,
      email: users.email,
      about: users.about,
      title: users.title,
      tos: users.tos,
      privacy: users.privacy,
      tosAcceptedOn: users.tosAcceptedOn,
      privacyAcceptedOn: users.privacyAcceptedOn,
      onboardedAt: users.onboardedAt,
      createdAt: users.createdAt,
      updatedAt: users.updatedAt,
    })
    .from(users)
    .where(eq(users.authUserId, authUserId))
    .limit(1);

  if (!account) {
    throw new NotFoundError('User', authUserId);
  }

  const { profileId, ...user } = account;

  if (!profileId) {
    return {
      exportedAt,
      user,
      profile: null,
      individual: null,
      posts: [],
      postReactions: [],
      proposals: [],
      attachments: [],
      customFormSubmissions: [],
      truncatedSections: [],
    };
  }

  const [
    profile,
    individual,
    subjectPosts,
    subjectReactions,
    subjectProposals,
    subjectAttachments,
    subjectFormSubmissions,
  ] = await Promise.all([
    readProfile(profileId),
    readIndividual(profileId),
    readPosts(profileId),
    readPostReactions(profileId),
    readProposals(profileId),
    readAttachments(profileId),
    readCustomFormSubmissions(profileId),
  ]);

  const sections = [
    subjectPosts,
    subjectReactions,
    subjectProposals,
    subjectAttachments,
    subjectFormSubmissions,
  ];

  return {
    exportedAt,
    user,
    profile,
    individual,
    posts: subjectPosts.rows,
    postReactions: subjectReactions.rows,
    proposals: subjectProposals.rows,
    attachments: subjectAttachments.rows,
    customFormSubmissions: subjectFormSubmissions.rows,
    truncatedSections: sections
      .filter(({ truncated }) => truncated)
      .map(({ section }) => section),
  };
};

interface CollectedSection<T> {
  section: PersonalDataExportSection;
  rows: T[];
  truncated: boolean;
}

// Reads one row past the ceiling to detect truncation without a count query.
const collectSection = async <T>({
  section,
  read,
}: {
  section: PersonalDataExportSection;
  read: (limit: number) => Promise<T[]>;
}): Promise<CollectedSection<T>> => {
  const rows = await read(PERSONAL_DATA_EXPORT_MAX_ROWS_PER_SECTION + 1);

  if (rows.length <= PERSONAL_DATA_EXPORT_MAX_ROWS_PER_SECTION) {
    return { section, rows, truncated: false };
  }

  logger.warn('Personal data export section truncated at the row ceiling', {
    section,
    ceiling: PERSONAL_DATA_EXPORT_MAX_ROWS_PER_SECTION,
  });

  return {
    section,
    rows: rows.slice(0, PERSONAL_DATA_EXPORT_MAX_ROWS_PER_SECTION),
    truncated: true,
  };
};

const readProfile = async (profileId: string) => {
  const [profile] = await db
    .select({
      id: profiles.id,
      name: profiles.name,
      slug: profiles.slug,
      bio: profiles.bio,
      mission: profiles.mission,
      email: profiles.email,
      phone: profiles.phone,
      website: profiles.website,
      address: profiles.address,
      city: profiles.city,
      state: profiles.state,
      postalCode: profiles.postalCode,
      createdAt: profiles.createdAt,
      updatedAt: profiles.updatedAt,
    })
    .from(profiles)
    .where(eq(profiles.id, profileId))
    .limit(1);

  return profile ?? null;
};

const readIndividual = async (profileId: string) => {
  const [individual] = await db
    .select({
      pronouns: individuals.pronouns,
      createdAt: individuals.createdAt,
      updatedAt: individuals.updatedAt,
    })
    .from(individuals)
    .where(eq(individuals.profileId, profileId))
    .limit(1);

  return individual ?? null;
};

const readPosts = (profileId: string) =>
  collectSection({
    section: 'posts',
    read: (limit) =>
      db
        .select({
          id: posts.id,
          content: posts.content,
          parentPostId: posts.parentPostId,
          rootPostId: posts.rootPostId,
          createdAt: posts.createdAt,
          updatedAt: posts.updatedAt,
        })
        .from(posts)
        .where(and(eq(posts.profileId, profileId), isNull(posts.deletedAt)))
        .orderBy(asc(posts.createdAt), asc(posts.id))
        .limit(limit),
  });

const readPostReactions = (profileId: string) =>
  collectSection({
    section: 'postReactions',
    read: (limit) =>
      db
        .select({
          postId: postReactions.postId,
          reactionType: postReactions.reactionType,
          createdAt: postReactions.createdAt,
        })
        .from(postReactions)
        .where(
          and(
            eq(postReactions.profileId, profileId),
            isNull(postReactions.deletedAt),
          ),
        )
        .orderBy(asc(postReactions.createdAt), asc(postReactions.id))
        .limit(limit),
  });

const whereSubmittedBySubject = (profileId: string) =>
  and(
    eq(proposals.submittedByProfileId, profileId),
    isNull(proposals.deletedAt),
    isNull(proposals.moderationDetachedAt),
  );

// The body lives in the collab document, and `proposalData` keeps
// creation-time title and budget, so both are resolved from the document.
const readProposals = async (profileId: string) => {
  const submitted = await collectSection({
    section: 'proposals',
    read: (limit) =>
      db
        .select({
          id: proposals.id,
          processInstanceId: proposals.processInstanceId,
          proposalData: proposals.proposalData,
          formSchemaId: proposals.formSchemaId,
          status: proposals.status,
          visibility: proposals.visibility,
          createdAt: proposals.createdAt,
          updatedAt: proposals.updatedAt,
          instanceData: processInstances.instanceData,
          processId: processInstances.processId,
        })
        .from(proposals)
        .innerJoin(
          processInstances,
          eq(processInstances.id, proposals.processInstanceId),
        )
        .where(whereSubmittedBySubject(profileId))
        .orderBy(asc(proposals.createdAt), asc(proposals.id))
        .limit(limit),
  });

  // A proposal with its own form reads under it, the rest under the instance's.
  const templateKeyOf = (row: {
    formSchemaId: string | null;
    processInstanceId: string;
  }) => row.formSchemaId ?? row.processInstanceId;
  const templateSources = new Map(
    submitted.rows.map((row) => [templateKeyOf(row), row]),
  );
  const templates = new Map(
    await pMap(
      templateSources,
      async ([templateKey, { instanceData, processId, formSchemaId }]) =>
        [
          templateKey,
          await resolveProposalTemplate(
            instanceData as Record<string, unknown> | null,
            processId,
            formSchemaId,
          ),
        ] as const,
      { concurrency: PERSONAL_DATA_EXPORT_TEMPLATE_CONCURRENCY },
    ),
  );

  const documents = await getProposalDocumentsContent(
    submitted.rows.map((row) => ({
      id: row.id,
      proposalData: row.proposalData,
      proposalTemplate: templates.get(templateKeyOf(row)),
      collaborationDocVersionId:
        row.status === ProposalStatus.DRAFT
          ? undefined
          : parseProposalData(row.proposalData).collaborationDocVersionId,
    })),
    // An export that drops a body silently is incomplete, so mark it.
    { onFetchError: 'unavailable' },
  );

  return {
    ...submitted,
    rows: submitted.rows.map(
      ({ instanceData, processId, proposalData, formSchemaId, ...row }) => {
        // The collab document's handles are ours, not the subject's.
        const { collaborationDocId, collaborationDocVersionId, ...snapshot } =
          parseProposalData(proposalData);
        const document = documents.get(row.id) ?? null;
        const { systemFieldOverrides } = buildProposalListPreview({
          documentContent: document ?? undefined,
          proposalTemplate:
            templates.get(templateKeyOf({ ...row, formSchemaId })) ?? null,
          existingBudget: snapshot.budget,
        });

        return {
          ...row,
          proposalData: { ...snapshot, ...systemFieldOverrides },
          document,
        };
      },
    ),
  };
};

const readAttachments = (profileId: string) =>
  collectSection({
    section: 'attachments',
    read: (limit) =>
      db
        .select({
          id: attachments.id,
          postId: attachments.postId,
          fileName: attachments.fileName,
          mimeType: attachments.mimeType,
          fileSize: attachments.fileSize,
          createdAt: attachments.createdAt,
        })
        .from(attachments)
        .where(
          and(
            eq(attachments.profileId, profileId),
            isNull(attachments.deletedAt),
          ),
        )
        .orderBy(asc(attachments.createdAt), asc(attachments.id))
        .limit(limit),
  });

// `profileId` is the target's, so proposal forms sit under the proposal.
const readCustomFormSubmissions = (profileId: string) =>
  collectSection({
    section: 'customFormSubmissions',
    read: (limit) =>
      db
        .select({
          id: customFormSubmissions.id,
          customFormId: customFormSubmissions.customFormId,
          profileId: customFormSubmissions.profileId,
          data: customFormSubmissions.data,
          createdAt: customFormSubmissions.createdAt,
          updatedAt: customFormSubmissions.updatedAt,
        })
        .from(customFormSubmissions)
        .where(
          and(
            or(
              eq(customFormSubmissions.profileId, profileId),
              inArray(
                customFormSubmissions.profileId,
                db
                  .select({ profileId: proposals.profileId })
                  .from(proposals)
                  .where(whereSubmittedBySubject(profileId)),
              ),
            ),
            isNull(customFormSubmissions.deletedAt),
          ),
        )
        .orderBy(
          asc(customFormSubmissions.createdAt),
          asc(customFormSubmissions.id),
        )
        .limit(limit),
  });
