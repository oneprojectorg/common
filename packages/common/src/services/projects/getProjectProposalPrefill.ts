import { getTextPreview } from '@op/core';
import { and, db, eq } from '@op/db/client';
import {
  decisionsVoteProposals,
  decisionsVoteSubmissions,
} from '@op/db/schema';
import type { User } from '@op/supabase/lib';
import { count as countFn } from 'drizzle-orm';

import type { MoneyAmount } from '../../money';
import { ConflictError, NotFoundError } from '../../utils';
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
import { resolveProposalFormSchema } from '../decision/resolveProposalFormSchema';
import { tiptapDocToPlainText } from '../decision/tiptapDocToPlainText';
import type { FormJsonSchema } from '../decision/types';
import {
  assertCanCreateProjectsFromProposals,
  assertProposalsConvertible,
} from './projectProposalAccess';
import { getProposalProjects } from './projectProposalLinks';
import {
  PROJECT_DESCRIPTION_MAX_LENGTH,
  PROJECT_NAME_MAX_LENGTH,
  type ProjectProposalsInput,
  createProjectFromProposalsInputSchema,
} from './schemas';

type ProjectProposalPrefill = {
  name: string;
  /** Plain text of the proposal's body, cut to the project description limit. */
  description: string;
  /** Null when the proposal has none, or only a place that was not geocoded. */
  location: LocationData | null;
  /** The organization that runs the process, which will steward the project. */
  steward: {
    id: string;
    name: string;
    avatarImage: { id: string; name: string | null; metadata: unknown } | null;
  };
  process: { name: string };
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
 * first one. The caller needs the same access as to make the project, and a
 * proposal that is already a project has none.
 */
export const getProjectProposalPrefill = async ({
  data,
  user,
}: {
  data: ProjectProposalsInput;
  user: User;
}): Promise<ProjectProposalPrefill> => {
  const { processInstanceId } = data;

  const { stewardProfileId } = await assertCanCreateProjectsFromProposals({
    user,
    processInstanceId,
  });

  const [[proposal], proposalProjects, instance, steward, resultsStats] =
    await Promise.all([
      assertProposalsConvertible({
        processInstanceId,
        proposalIds: data.proposalIds,
      }),
      getProposalProjects({ processInstanceId, proposalIds: data.proposalIds }),
      db.query.processInstances.findFirst({
        where: { id: processInstanceId },
        columns: { name: true, instanceData: true, processId: true },
      }),
      db.query.profiles.findFirst({
        where: { id: stewardProfileId },
        columns: { id: true, name: true },
        with: {
          avatarImage: { columns: { id: true, name: true, metadata: true } },
        },
      }),
      getResultsStats({ instanceId: processInstanceId, user }),
    ]);

  if (!proposal || !instance) {
    throw new NotFoundError('Process instance', processInstanceId);
  }

  if (!steward) {
    throw new NotFoundError('Organization', stewardProfileId);
  }

  if (proposalProjects.length > 0) {
    throw new ConflictError('A proposal is already a project');
  }

  const proposalData = parseProposalData(proposal.proposalData);
  const parsedLocation =
    createProjectFromProposalsInputSchema.shape.location.safeParse(
      proposalData.location ?? null,
    );

  const formSchema = await resolveProposalFormSchema(
    instance.instanceData,
    instance.processId,
    proposal.formSchemaId,
  );

  const [documents, submitter, voteCount] = await Promise.all([
    getProposalDocumentsContent([
      {
        id: proposal.id,
        proposalData: proposal.proposalData,
        formSchema,
        collaborationDocVersionId: proposalData.collaborationDocVersionId,
      },
    ]),
    db.query.proposals.findFirst({
      where: { id: proposal.id },
      columns: { id: true },
      with: { submittedBy: { columns: { name: true, slug: true } } },
    }),
    resultsStats?.membersVoted
      ? getProposalVoteCount({ processInstanceId, proposalId: proposal.id })
      : null,
  ]);
  const documentContent = documents.get(proposal.id);
  const { systemFieldOverrides } = buildProposalListPreview({
    documentContent,
    formSchema,
    existingBudget: proposalData.budget,
  });
  const submitterName =
    submitter?.submittedBy.name || submitter?.submittedBy.slug;

  return {
    name: proposal.title.slice(0, PROJECT_NAME_MAX_LENGTH),
    description: getProposalBodyText({ documentContent, formSchema }).slice(
      0,
      PROJECT_DESCRIPTION_MAX_LENGTH,
    ),
    location: parsedLocation.success ? (parsedLocation.data ?? null) : null,
    steward,
    process: { name: instance.name },
    proposal: {
      budget: systemFieldOverrides.budget ?? proposalData.budget ?? null,
      categories: normalizeProposalCategories(proposalData.category),
      voteCount,
      submittedBy: submitterName ? { name: submitterName } : null,
    },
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
