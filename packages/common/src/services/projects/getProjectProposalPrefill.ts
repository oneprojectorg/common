import { db } from '@op/db/client';
import type { User } from '@op/supabase/lib';

import { ConflictError, NotFoundError } from '../../utils';
import { getProposalDocumentsContent } from '../decision/getProposalDocumentsContent';
import {
  type LocationData,
  type ProposalData,
  parseProposalData,
} from '../decision/proposalDataSchema';
import { collectProposalBodyDoc } from '../decision/proposalListPreview';
import { resolveProposalFormSchema } from '../decision/resolveProposalFormSchema';
import { tiptapDocToPlainText } from '../decision/tiptapDocToPlainText';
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

  const [[proposal], proposalProjects, instance, steward] = await Promise.all([
    assertProposalsConvertible({
      processInstanceId,
      proposalIds: data.proposalIds,
    }),
    getProposalProjects({ processInstanceId, proposalIds: data.proposalIds }),
    db.query.processInstances.findFirst({
      where: { id: processInstanceId },
      columns: { instanceData: true, processId: true },
    }),
    db.query.profiles.findFirst({
      where: { id: stewardProfileId },
      columns: { id: true, name: true },
      with: {
        avatarImage: { columns: { id: true, name: true, metadata: true } },
      },
    }),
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

  return {
    name: proposal.title.slice(0, PROJECT_NAME_MAX_LENGTH),
    description: (
      await getProposalBodyText({ proposal, instance, proposalData })
    ).slice(0, PROJECT_DESCRIPTION_MAX_LENGTH),
    location: parsedLocation.success ? (parsedLocation.data ?? null) : null,
    steward,
  };
};

/**
 * The plain text of the proposal's collaborative document. Empty for a legacy
 * proposal with an HTML description, and when the document did not load.
 */
const getProposalBodyText = async ({
  proposal,
  instance,
  proposalData,
}: {
  proposal: { id: string; proposalData: unknown; formSchemaId: string | null };
  instance: { instanceData: unknown; processId: string | null };
  proposalData: ProposalData;
}): Promise<string> => {
  const formSchema = await resolveProposalFormSchema(
    instance.instanceData,
    instance.processId,
    proposal.formSchemaId,
  );
  const documents = await getProposalDocumentsContent([
    {
      id: proposal.id,
      proposalData: proposal.proposalData,
      formSchema,
      collaborationDocVersionId: proposalData.collaborationDocVersionId,
    },
  ]);
  const document = documents.get(proposal.id);

  if (document?.type !== 'json') {
    return '';
  }

  const bodyDoc = collectProposalBodyDoc({
    fragments: document.fragments,
    formSchema,
  });

  return tiptapDocToPlainText(bodyDoc).trim();
};
