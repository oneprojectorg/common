import {
  encodeFragmentsAsUpdate,
  getFragmentsJson,
} from '@op/collab/fragments';
import { db } from '@op/db';
import {
  EntityType,
  ProposalStatus,
  collaborationDocumentVersions,
  collaborationDocuments,
  proposalCategories,
  proposalHistory,
  proposals,
  profileUserToAccessRoles,
  profileUsers,
  profiles,
  profilesLocations,
} from '@op/db/schema';
import { ROLES } from '@op/db/seedData/accessControl';
import { sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';

// `@op/collab` and `@op/common` depend on `@op/db`, so this package cannot
// declare them; the seed imports their pure modules by path instead.
import { assembleProposalDataFromFragments } from '../../src/services/decision/assembleProposalData';
import {
  type GeneratedProposal,
  type Place,
  type Random,
  createProposalContent,
  pickDraftFragments,
  slugify,
} from './content';
import { scaleProposalTemplate } from './formSchema';
import { FIRST_SHORT_CODE, type People, type Person } from './setup';

export interface PlannedProposal {
  index: number;
  id: string;
  profileId: string;
  profileUserId: string;
  collaborationDocId: string;
  /** `tiptap`: the document has no `collaboration_documents` row (TipTap Cloud). */
  backend: 'hocuspocus' | 'tiptap';
  isSubmitted: boolean;
  isGiant: boolean;
  shortCode: number | null;
  author: Person;
  createdAt: string;
  submittedAt: string;
}

const DRAFT_SHARE = 0.08;
const ADMIN_AUTHOR_EVERY = 10;
const DOCUMENT_INSERT_CHUNK = 100;
const SEED_PERIOD_MS = 45 * 24 * 60 * 60 * 1000;
/** One 40,000-word document per this many of ours, the eighth of each run. */
const GIANT_EVERY = 2_500;
const GIANT_OFFSET = 7;

/**
 * One entry per proposal, oldest first: the TipTap documents first, as they
 * predate our server, then ours. Submitted proposals get short codes in that
 * order, as each submit takes the next one (ADR 0010).
 */
export function planProposals({
  random,
  count,
  tipTapCount,
  people,
  instanceId,
}: {
  random: Random;
  count: number;
  tipTapCount: number;
  people: People;
  instanceId: string;
}): PlannedProposal[] {
  const total = tipTapCount + count;
  const start = Date.now() - SEED_PERIOD_MS;
  let nextShortCode = FIRST_SHORT_CODE;

  return Array.from({ length: total }, (_, index) => {
    const id = randomUUID();
    const isSubmitted = random() >= DRAFT_SHARE;
    const author =
      index % ADMIN_AUTHOR_EVERY === 0
        ? people.admin
        : people.authors[Math.floor(random() * people.authors.length)];
    if (!author) {
      throw new Error(`No author for proposal ${index} of ${instanceId}`);
    }
    const createdAt = start + (index / total) * SEED_PERIOD_MS;
    const submittedAt = createdAt + random() * 60 * 60 * 1000;

    return {
      index,
      id,
      profileId: randomUUID(),
      profileUserId: randomUUID(),
      collaborationDocId: `proposal-${id}`,
      backend: index < tipTapCount ? 'tiptap' : 'hocuspocus',
      isSubmitted,
      isGiant: (index - tipTapCount) % GIANT_EVERY === GIANT_OFFSET,
      shortCode: isSubmitted ? nextShortCode++ : null,
      author,
      createdAt: new Date(createdAt).toISOString(),
      submittedAt: new Date(submittedAt).toISOString(),
    };
  });
}

/**
 * Writes one batch in one transaction, with what `insertProposalDraft` and
 * `finalizeProposalSubmission` write for each proposal: the proposal profile
 * with the author as its owner (Admin role), the document row, the submitted
 * version and its `formData`, one history row per submit, the category links
 * and the profile location. Returns the state size of each document row.
 */
export async function insertProposalBatch({
  batch,
  random,
  places,
  locationIds,
  categoryTermIds,
  instanceId,
}: {
  batch: PlannedProposal[];
  random: Random;
  places: Place[];
  locationIds: Map<string, string>;
  categoryTermIds: Map<string, string>;
  instanceId: string;
}): Promise<number[]> {
  const rows = batch.map((planned) =>
    buildRows({
      planned,
      content: createProposalContent({
        random,
        isGiant: planned.isGiant,
        places,
      }),
      random,
    }),
  );
  const documents = rows.flatMap((row) => (row.document ? [row.document] : []));
  const versions = rows.flatMap((row) => (row.version ? [row.version] : []));
  const submitted = batch.filter((planned) => planned.isSubmitted);

  await db.transaction(async (tx) => {
    await tx.insert(profiles).values(
      rows.map(({ planned, content }) => ({
        id: planned.profileId,
        type: EntityType.PROPOSAL,
        name: content.title,
        slug: `${slugify(content.title).slice(0, 30) || 'proposal'}-${instanceId.slice(0, 8)}-${planned.index + 1}`,
        createdAt: planned.createdAt,
        updatedAt: planned.createdAt,
      })),
    );
    await tx.insert(profileUsers).values(
      batch.map((planned) => ({
        id: planned.profileUserId,
        profileId: planned.profileId,
        authUserId: planned.author.authUserId,
        email: planned.author.email,
        isOwner: true,
      })),
    );
    await tx.insert(profileUserToAccessRoles).values(
      batch.map((planned) => ({
        profileUserId: planned.profileUserId,
        accessRoleId: ROLES.ADMIN.id,
      })),
    );

    for (
      let start = 0;
      start < documents.length;
      start += DOCUMENT_INSERT_CHUNK
    ) {
      await tx
        .insert(collaborationDocuments)
        .values(documents.slice(start, start + DOCUMENT_INSERT_CHUNK));
    }

    // The version copies the stored row, as `createDocumentVersion` does.
    if (versions.length > 0) {
      await tx.execute(sql`
        insert into ${collaborationDocumentVersions}
          (id, document_id, number, kind, state, fragments_json, created_by_profile_id, created_at)
        select version.id, document.id, 1, 'submitted', document.state,
          document.fragments_json, version.created_by_profile_id, version.created_at
        from jsonb_to_recordset(${JSON.stringify(versions)}::jsonb)
          as version(id uuid, document_id uuid, created_by_profile_id uuid, created_at timestamptz)
        join ${collaborationDocuments} document on document.id = version.document_id`);
    }

    await tx.insert(proposals).values(
      rows.map(({ planned, proposalData }) => ({
        id: planned.id,
        processInstanceId: instanceId,
        proposalData,
        status: planned.isSubmitted
          ? ProposalStatus.SUBMITTED
          : ProposalStatus.DRAFT,
        shortCode: planned.shortCode,
        submittedByProfileId: planned.author.profileId,
        profileId: planned.profileId,
        createdAt: planned.createdAt,
        updatedAt: planned.isSubmitted
          ? planned.submittedAt
          : planned.createdAt,
      })),
    );

    // The rows the history trigger writes when a draft becomes submitted; an
    // insert fires no trigger.
    if (submitted.length > 0) {
      const submits = submitted.map((planned) => ({
        id: planned.id,
        submitted_at: planned.submittedAt,
      }));
      await tx.execute(sql`
        insert into ${proposalHistory}
          (id, process_instance_id, proposal_data, status, visibility,
           submitted_by_profile_id, profile_id, last_edited_by_profile_id,
           created_at, updated_at, deleted_at, moderation_detached_at,
           history_id, valid_during, history_created_at)
        select proposal.id, proposal.process_instance_id, proposal.proposal_data,
          proposal.status, proposal.visibility, proposal.submitted_by_profile_id,
          proposal.profile_id, proposal.last_edited_by_profile_id,
          proposal.created_at, proposal.updated_at, proposal.deleted_at,
          proposal.moderation_detached_at, gen_random_uuid(),
          tstzrange(submit.submitted_at, null), submit.submitted_at
        from jsonb_to_recordset(${JSON.stringify(submits)}::jsonb)
          as submit(id uuid, submitted_at timestamptz)
        join ${proposals} proposal on proposal.id = submit.id`);
    }

    await tx.insert(proposalCategories).values(
      rows.flatMap(({ planned, content }) =>
        content.categories.map((label) => ({
          proposalId: planned.id,
          taxonomyTermId: getRequired(categoryTermIds, label),
        })),
      ),
    );
    await tx.insert(profilesLocations).values(
      rows.map(({ planned, content }) => ({
        profileId: planned.profileId,
        locationId: getRequired(locationIds, content.location.placeId),
      })),
    );
  });

  return documents.map((document) => document.state.byteLength);
}

function buildRows({
  planned,
  content,
  random,
}: {
  planned: PlannedProposal;
  content: GeneratedProposal;
  random: Random;
}) {
  // A draft's document holds only some fields; its `proposal_data` has what autosave writes.
  const fragments = planned.isSubmitted
    ? content.fragments
    : pickDraftFragments(random, content);
  const draftData = {
    title: content.title,
    collaborationDocId: planned.collaborationDocId,
    category: content.categories,
    budget: content.budget,
    location: content.location,
  };

  if (planned.backend === 'tiptap') {
    return {
      planned,
      content,
      document: null,
      version: null,
      // A TipTap submit stamps the TipTap version number and, before
      // `formData` existed, nothing else.
      proposalData: planned.isSubmitted
        ? {
            ...draftData,
            collaborationDocVersionId: 1 + Math.floor(random() * 8),
          }
        : draftData,
    };
  }

  const state = encodeFragmentsAsUpdate(fragments);
  const fragmentsJson = getFragmentsJson(state);
  const document = {
    id: randomUUID(),
    name: planned.collaborationDocId,
    state,
    fragmentsJson,
    createdAt: planned.createdAt,
    updatedAt: planned.submittedAt,
  };

  if (!planned.isSubmitted) {
    return {
      planned,
      content,
      document,
      version: null,
      proposalData: draftData,
    };
  }

  const version = {
    id: randomUUID(),
    document_id: document.id,
    created_by_profile_id: planned.author.profileId,
    created_at: planned.submittedAt,
  };
  return {
    planned,
    content,
    document,
    version,
    proposalData: {
      ...draftData,
      collaborationDocVersionId: version.id,
      formData: assembleProposalDataFromFragments(
        scaleProposalTemplate,
        fragmentsJson,
      ),
    },
  };
}

function getRequired(values: Map<string, string>, key: string): string {
  const value = values.get(key);
  if (!value) {
    throw new Error(`No seeded row for "${key}"`);
  }
  return value;
}
