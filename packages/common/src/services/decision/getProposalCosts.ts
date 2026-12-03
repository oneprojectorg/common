import type { AmountUnit } from '@op/types/amountUnit';

import { BallotCostError, CommonError } from '../../utils';
import { getFieldAmount, getFieldUnit, isSameUnit } from './fieldUnit';
import { getProposalDocumentsContent } from './getProposalDocumentsContent';
import { parseProposalData } from './proposalDataSchema';
import { resolveDocumentFieldValues } from './proposalListPreview';
import type { ProposalTemplateSchema } from './types';

export type ProposalCosts = ReadonlyMap<string, number | null>;

/** A proposal's price, or why it has none; left for the caller to throw. */
export type ProposalCostResult =
  | number
  | null
  | UnpriceableCostError
  | ProposalCostUnavailableError;

/** One proposal's cost is filled in but cannot be priced; the message is worded for a ballot. */
export class UnpriceableCostError extends BallotCostError {
  constructor(
    readonly field: string,
    readonly proposalTitle: string,
  ) {
    super(
      `The ${field} of "${proposalTitle}" is not a valid amount, so this ballot cannot be priced. Remove it from your ballot, or ask an admin to correct the proposal.`,
    );
  }
}

/** A proposal's form does not price the cost field in the ballot's unit. */
export class UnpricedFormError extends BallotCostError {
  constructor(
    readonly field: string,
    readonly proposalTitle: string,
  ) {
    super(
      `Voting is misconfigured: the form of "${proposalTitle}" does not price "${field}" in the ballot's unit, so this ballot cannot be priced. Ask an admin to correct the decision.`,
    );
  }
}

/** A proposal's document could not be read, so its current cost is unknown. */
export class ProposalCostUnavailableError extends CommonError {
  constructor(readonly proposalTitle: string) {
    super(
      `Could not read the current cost of "${proposalTitle}". Please try again.`,
    );
  }
}

/**
 * Reads the live document; `proposalData` is a snapshot that goes stale on
 * edit. Throws the first proposal's pricing error.
 */
export async function getProposalCosts(
  input: Parameters<typeof priceProposals>[0],
): Promise<ProposalCosts> {
  const results = await priceProposals(input);
  return new Map(
    [...results].map(([id, result]) => {
      if (result instanceof Error) {
        throw result;
      }
      return [id, result];
    }),
  );
}

/** As {@link getProposalCosts}, with each proposal read under its own form. */
export async function getProposalCostsPerForm({
  proposals,
  templateFor,
  ...options
}: Omit<Parameters<typeof priceProposals>[0], 'proposalTemplate'> & {
  templateFor: (proposalId: string) => ProposalTemplateSchema | null;
}): Promise<ProposalCosts> {
  const byTemplate = new Map<
    ProposalTemplateSchema | null,
    Array<{ id: string; proposalData: unknown }>
  >();
  for (const proposal of proposals) {
    const template = templateFor(proposal.id);
    byTemplate.set(template, [...(byTemplate.get(template) ?? []), proposal]);
  }

  const groupResults = await Promise.all(
    [...byTemplate].map(
      async ([proposalTemplate, group]): Promise<
        ReadonlyMap<string, ProposalCostResult | UnpricedFormError>
      > => {
        const formUnit = getFieldUnit(
          proposalTemplate?.properties?.[options.voterCostField],
        );
        // A form that prices the field in no unit, or another one, must not ride free.
        if (!formUnit || !isSameUnit(formUnit, options.unit)) {
          return new Map(
            group.map(
              ({ id, proposalData }): [string, UnpricedFormError | null] => [
                id,
                options.unreadable === 'null'
                  ? null
                  : new UnpricedFormError(
                      options.voterCostField,
                      parseProposalData(proposalData).title ?? id,
                    ),
              ],
            ),
          );
        }

        return priceProposals({
          ...options,
          proposals: group,
          proposalTemplate,
        });
      },
    ),
  );
  const results = new Map(groupResults.flatMap((result) => [...result]));

  // Proposal order, not group order, so the first proposal's error is thrown.
  const costs = new Map<string, number | null>();
  for (const { id } of proposals) {
    const result = results.get(id);
    if (result instanceof Error) {
      throw result;
    }
    costs.set(id, result ?? null);
  }

  return costs;
}

/** As {@link getProposalCosts}, but hands back each pricing error instead of throwing it. */
export async function priceProposals({
  proposals,
  proposalTemplate,
  voterCostField,
  unit,
  unreadable = 'throw',
  otherUnit = 'free',
}: {
  proposals: Array<{ id: string; proposalData: unknown }>;
  proposalTemplate: ProposalTemplateSchema | null;
  voterCostField: string;
  unit: AmountUnit;
  unreadable?: 'throw' | 'null';
  /**
   * A value in another unit, or a negative amount. A ballot lets it through
   * free; a selection that funds what it picks passes `'throw'`.
   */
  otherUnit?: 'free' | 'throw';
}): Promise<ReadonlyMap<string, ProposalCostResult>> {
  const documentContentMap = await getProposalDocumentsContent(
    proposals.map(({ id, proposalData }) => ({
      id,
      proposalData,
      proposalTemplate,
    })),
    { onFetchError: 'unavailable' },
  );

  return new Map(
    proposals.map(({ id, proposalData }): [string, ProposalCostResult] => {
      const documentContent = documentContentMap.get(id);

      // Charging the stale snapshot could let an over-budget ballot through.
      if (documentContent?.type === 'unavailable') {
        if (unreadable === 'null') {
          return [id, null];
        }
        return [
          id,
          new ProposalCostUnavailableError(
            parseProposalData(proposalData).title ?? id,
          ),
        ];
      }

      const value =
        documentContent?.type === 'json'
          ? resolveDocumentFieldValues({
              fragments: documentContent.fragments,
              proposalTemplate,
              keys: [voterCostField],
            })[voterCostField]
          : parseProposalData(proposalData)[voterCostField];
      const amount = getFieldAmount({ value, unit });

      // A cost that is filled in but unreadable must not ride free on a capped ballot.
      const unpriceable =
        amount === null &&
        isFilledIn(value) &&
        (otherUnit === 'throw' || typeof value === 'string');
      if (unpriceable) {
        if (unreadable === 'null') {
          return [id, null];
        }
        const title = parseProposalData(proposalData).title ?? id;

        return [id, new UnpriceableCostError(voterCostField, title)];
      }

      return [id, amount];
    }),
  );
}

function isFilledIn(value: unknown): boolean {
  if (typeof value === 'string') {
    return value.trim().length > 0;
  }
  return value !== null && value !== undefined;
}
