import { db } from '@op/db/client';

import type { MoneyAmount } from '../../money';
import { getProposalDocumentsContent } from '../decision/getProposalDocumentsContent';
import { parseProposalData } from '../decision/proposalDataSchema';
import { buildProposalListPreview } from '../decision/proposalListPreview';
import {
  type LegacyFormSchemaSource,
  resolveProposalFormSchemas,
} from '../decision/resolveProposalFormSchema';

/** What a project shows of the proposals it was made from. */
export type ProjectProposalSummary = {
  /** The amount of a project made from one proposal. Null for none, or for a combined project. */
  amount: MoneyAmount | null;
  /** The categories that every proposal of the project has. */
  categories: string[];
};

type SummaryProposal = {
  id: string;
  proposalData: unknown;
  formSchemaId: string | null;
  processInstance: { id: string } & LegacyFormSchemaSource;
};

/**
 * The amount and categories of each project made from proposals, by project
 * id. A project made from scratch is left out. The amount is read as the
 * results page reads it: from the proposal's document, else its data.
 */
export const getProjectProposalSummaries = async ({
  projectIds,
}: {
  projectIds: string[];
}): Promise<Map<string, ProjectProposalSummary>> => {
  if (projectIds.length === 0) {
    return new Map();
  }

  const links = await db.query.projectProposals.findMany({
    where: { projectId: { in: projectIds }, deletedAt: { isNull: true } },
    columns: { projectId: true },
    with: {
      proposal: {
        columns: { id: true, proposalData: true, formSchemaId: true },
        with: {
          processInstance: {
            columns: { id: true, instanceData: true, processId: true },
          },
        },
      },
    },
  });

  const proposalsByProject = groupBy({
    items: links.map(({ projectId, proposal }) => ({ projectId, proposal })),
    getKey: ({ projectId }) => projectId,
  });
  const amounts = await getProposalAmounts(
    [...proposalsByProject.values()].flatMap((group) =>
      group.length === 1 ? group.map(({ proposal }) => proposal) : [],
    ),
  );

  return new Map(
    [...proposalsByProject].map(([projectId, group]) => {
      const [first, ...rest] = group.map(
        ({ proposal }) => parseProposalData(proposal.proposalData).category,
      );
      const categories = (first ?? []).filter((category) =>
        rest.every((own) => own.includes(category)),
      );
      const [single] = group.length === 1 ? group : [];

      return [
        projectId,
        {
          amount: single ? (amounts.get(single.proposal.id) ?? null) : null,
          categories,
        },
      ];
    }),
  );
};

/** The amount of each proposal that asks for one, by proposal id. */
const getProposalAmounts = async (
  proposals: SummaryProposal[],
): Promise<Map<string, MoneyAmount>> => {
  const proposalsByInstance = groupBy({
    items: proposals,
    getKey: ({ processInstance }) => processInstance.id,
  });
  const amounts = new Map<string, MoneyAmount>();

  await Promise.all(
    [...proposalsByInstance.values()].map(async (instanceProposals) => {
      const [firstProposal] = instanceProposals;

      if (!firstProposal) {
        return;
      }

      const getFormSchema = await resolveProposalFormSchemas({
        proposals: instanceProposals,
        instance: firstProposal.processInstance,
      });
      const documents = await getProposalDocumentsContent(
        instanceProposals.map((proposal) => ({
          id: proposal.id,
          proposalData: proposal.proposalData,
          formSchema: getFormSchema(proposal.id),
          collaborationDocVersionId: parseProposalData(proposal.proposalData)
            .collaborationDocVersionId,
        })),
        { onFetchError: 'omit' },
      );

      for (const proposal of instanceProposals) {
        const { budget } = parseProposalData(proposal.proposalData);
        const { systemFieldOverrides } = buildProposalListPreview({
          documentContent: documents.get(proposal.id),
          formSchema: getFormSchema(proposal.id),
          existingBudget: budget,
        });
        const amount = systemFieldOverrides.budget ?? budget;

        if (amount) {
          amounts.set(proposal.id, amount);
        }
      }
    }),
  );

  return amounts;
};

const groupBy = <T>({
  items,
  getKey,
}: {
  items: T[];
  getKey: (item: T) => string;
}): Map<string, T[]> => {
  const groups = new Map<string, T[]>();

  for (const item of items) {
    const key = getKey(item);
    groups.set(key, [...(groups.get(key) ?? []), item]);
  }

  return groups;
};
