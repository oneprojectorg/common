import { getTextPreview } from '@op/core';
import { and, db, eq } from '@op/db/client';
import {
  decisionsVoteProposals,
  decisionsVoteSubmissions,
} from '@op/db/schema';
import type { User } from '@op/supabase/lib';
import { count as countFn } from 'drizzle-orm';

import type { MoneyAmount } from '../../money';
import { NotFoundError } from '../../utils';
import {
  type ProposalDocumentContent,
  getProposalDocumentsContent,
} from '../decision/getProposalDocumentsContent';
import { getResultsStats } from '../decision/getResultsStats';
import {
  type LocationData,
  normalizeProposalCategories,
  parseProposalData,
} from '../decision/proposalDataSchema';
import {
  buildProposalListPreview,
  collectProposalBodyDoc,
} from '../decision/proposalListPreview';
import {
  type LegacyFormSchemaSource,
  resolveProposalFormSchemas,
} from '../decision/resolveProposalFormSchema';
import { tiptapDocToPlainText } from '../decision/tiptapDocToPlainText';
import type { FormJsonSchema } from '../decision/types';
import {
  type ConvertibleProposal,
  assertCanCreateProjectsFromProposals,
  assertProposalsConvertible,
} from './projectProposalAccess';
import { getProposalFollowerCount } from './proposalFollowers';
import {
  PROJECT_DESCRIPTION_MAX_LENGTH,
  PROJECT_NAME_MAX_LENGTH,
  type ProjectProposalsInput,
  projectLocationSchema,
} from './schemas';

/** The details a project made from a proposal starts with. */
export type ProjectProposalDefaults = {
  name: string;
  /** Plain text of the proposal's body, cut to the project description limit. */
  description: string;
  /** Null when the proposal has none, or only a place that was not geocoded. */
  location: LocationData | null;
};

type PrefillProfile = {
  id: string;
  name: string;
  avatarImage: { id: string; name: string | null; metadata: unknown } | null;
};

type ProjectProposalPrefill = ProjectProposalDefaults & {
  /**
   * The organization that runs the process, which will steward the project.
   * Null when a person runs the process: the caller picks the stewards.
   */
  steward: PrefillProfile | null;
  /** The proposals that a person submitted as an organization, with it. */
  submitterOrganizations: {
    proposalId: string;
    organization: PrefillProfile;
  }[];
  process: { name: string };
  /** How many profiles follow at least one of the proposals, each once. */
  followerCount: number;
  /** What the proposal card shows about the proposal. */
  proposal: {
    /** Null when the proposal asks for no amount. */
    budget: MoneyAmount | null;
    categories: string[];
    /** Null when the process has no vote result, as on the results page. */
    voteCount: number | null;
    submittedBy: { name: string } | null;
  };
};

/**
 * The details a project made from these proposals starts with, read from the
 * first one, and the followers and submitting organizations of all of them. The caller needs the same
 * access as to make the project.
 */
export const getProjectProposalPrefill = async ({
  data,
  user,
}: {
  data: ProjectProposalsInput;
  user: User;
}): Promise<ProjectProposalPrefill> => {
  const { processInstanceId } = data;

  const stewardship = await assertCanCreateProjectsFromProposals({
    user,
    processInstanceId,
  });

  const [proposals, instance, steward, resultsStats] = await Promise.all([
    assertProposalsConvertible({
      processInstanceId,
      proposalIds: data.proposalIds,
    }),
    db.query.processInstances.findFirst({
      where: { id: processInstanceId },
      columns: { name: true, instanceData: true, processId: true },
    }),
    stewardship.runBy === 'organization'
      ? db.query.profiles.findFirst({
          where: { id: stewardship.stewardProfileId },
          columns: { id: true, name: true },
          with: {
            avatarImage: { columns: { id: true, name: true, metadata: true } },
          },
        })
      : null,
    getResultsStats({ instanceId: processInstanceId, user }),
  ]);
  const [proposal] = proposals;

  if (!proposal || !instance) {
    throw new NotFoundError('Process instance', processInstanceId);
  }

  if (stewardship.runBy === 'organization' && !steward) {
    throw new NotFoundError('Organization', stewardship.stewardProfileId);
  }

  const [
    [content],
    submitter,
    voteCount,
    followerCount,
    submitterOrganizations,
  ] = await Promise.all([
    getProposalContents({ instance, proposals: [proposal] }),
    db.query.proposals.findFirst({
      where: { id: proposal.id },
      columns: { id: true },
      with: { submittedBy: { columns: { name: true, slug: true } } },
    }),
    resultsStats?.membersVoted
      ? getProposalVoteCount({ processInstanceId, proposalId: proposal.id })
      : null,
    getProposalFollowerCount({
      proposalProfileIds: proposals.map(({ profileId }) => profileId),
    }),
    db.query.proposals.findMany({
      where: {
        id: { in: proposals.map(({ id }) => id) },
        submittedBy: { organization: true },
      },
      columns: { id: true },
      with: {
        submittedBy: {
          columns: { id: true, name: true },
          with: {
            avatarImage: { columns: { id: true, name: true, metadata: true } },
          },
        },
      },
    }),
  ]);

  if (!content) {
    throw new NotFoundError('Proposal', proposal.id);
  }

  const proposalData = parseProposalData(proposal.proposalData);
  const { systemFieldOverrides } = buildProposalListPreview({
    documentContent: content.documentContent,
    formSchema: content.formSchema,
    existingBudget: proposalData.budget,
  });
  const submitterName =
    submitter?.submittedBy.name || submitter?.submittedBy.slug;

  return {
    ...getProjectDefaults(content),
    steward: steward ?? null,
    submitterOrganizations: submitterOrganizations.map(
      ({ id, submittedBy }) => ({ proposalId: id, organization: submittedBy }),
    ),
    process: { name: instance.name },
    followerCount,
    proposal: {
      budget: systemFieldOverrides.budget ?? proposalData.budget ?? null,
      categories: normalizeProposalCategories(proposalData.category),
      voteCount,
      submittedBy: submitterName ? { name: submitterName } : null,
    },
  };
};

/**
 * The details each project starts with, read from its first proposal, in the
 * order of `proposals`. Reads all their documents in one batch.
 */
export const getProjectProposalDefaults = async ({
  instance,
  proposals,
}: {
  instance: LegacyFormSchemaSource;
  proposals: ConvertibleProposal[];
}): Promise<ProjectProposalDefaults[]> => {
  const contents = await getProposalContents({ instance, proposals });

  return contents.map(getProjectDefaults);
};

type ProposalContent = {
  proposal: ConvertibleProposal;
  formSchema: FormJsonSchema | null;
  documentContent: ProposalDocumentContent | undefined;
};

const getProposalContents = async ({
  instance,
  proposals,
}: {
  instance: LegacyFormSchemaSource;
  proposals: ConvertibleProposal[];
}): Promise<ProposalContent[]> => {
  const getFormSchema = await resolveProposalFormSchemas({
    proposals,
    instance,
  });
  const documents = await getProposalDocumentsContent(
    proposals.map((proposal) => ({
      id: proposal.id,
      proposalData: proposal.proposalData,
      formSchema: getFormSchema(proposal.id),
      collaborationDocVersionId: parseProposalData(proposal.proposalData)
        .collaborationDocVersionId,
    })),
  );

  return proposals.map((proposal) => ({
    proposal,
    formSchema: getFormSchema(proposal.id),
    documentContent: documents.get(proposal.id),
  }));
};

const getProjectDefaults = ({
  proposal,
  formSchema,
  documentContent,
}: ProposalContent): ProjectProposalDefaults => {
  const parsedLocation = projectLocationSchema.safeParse(
    parseProposalData(proposal.proposalData).location ?? null,
  );

  return {
    name: proposal.title.slice(0, PROJECT_NAME_MAX_LENGTH),
    description: getProposalBodyText({ documentContent, formSchema }).slice(
      0,
      PROJECT_DESCRIPTION_MAX_LENGTH,
    ),
    location: parsedLocation.success ? (parsedLocation.data ?? null) : null,
  };
};

/**
 * The plain text of the proposal's body: the text fields of its collaborative
 * document, or its legacy HTML description. Empty when the document did not load.
 */
const getProposalBodyText = ({
  documentContent,
  formSchema,
}: {
  documentContent: ProposalDocumentContent | undefined;
  formSchema: FormJsonSchema | null;
}): string => {
  if (documentContent?.type === 'html') {
    return getTextPreview({
      content: documentContent.content,
      maxLines: Number.MAX_SAFE_INTEGER,
      maxLength: PROJECT_DESCRIPTION_MAX_LENGTH,
    });
  }

  if (documentContent?.type !== 'json') {
    return '';
  }

  const bodyDoc = collectProposalBodyDoc({
    fragments: documentContent.fragments,
    formSchema,
  });

  return tiptapDocToPlainText(bodyDoc).trim();
};

const getProposalVoteCount = async ({
  processInstanceId,
  proposalId,
}: {
  processInstanceId: string;
  proposalId: string;
}): Promise<number> => {
  const [row] = await db
    .select({ count: countFn() })
    .from(decisionsVoteProposals)
    .innerJoin(
      decisionsVoteSubmissions,
      eq(decisionsVoteProposals.voteSubmissionId, decisionsVoteSubmissions.id),
    )
    .where(
      and(
        eq(decisionsVoteProposals.proposalId, proposalId),
        eq(decisionsVoteSubmissions.processInstanceId, processInstanceId),
      ),
    );

  return Number(row?.count ?? 0);
};
