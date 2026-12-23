import { trackUserVoted } from '@op/analytics';
import { db, sql } from '@op/db/client';
import {
  type VoteData,
  type VoteSource,
  decisionsVoteProposals,
  decisionsVoteSubmissions,
} from '@op/db/schema';
import { logger } from '@op/logging';
import type { User } from '@op/supabase/lib';
import type { AmountUnit } from '@op/types/amountUnit';
import { waitUntil } from '@vercel/functions';
import { permission } from 'access-zones';

import {
  CommonError,
  NotFoundError,
  UnauthorizedError,
  ValidationError,
  VoteOutsideDistrictError,
  VoterNotEnrolledError,
} from '../../utils';
import { assertInstanceProfileAccess, getIndividualProfileId } from '../access';
import { assertProfileAccess } from '../assert';
import {
  assertDecisionOpen,
  assertDecisionOpenForWrite,
  isDecisionClosed,
} from './assertDecisionOpen';
import { getBallotProposalFilter } from './getBallotProposalFilter';
import type { ProposalCosts } from './getProposalCosts';
import {
  getAmountsInUnit,
  getProposalCostsByForm,
} from './getProposalCostsByForm';
import { type InstanceWithPhases, resolvePhases } from './instancePhases';
import { decisionPermission } from './permissions';
import { resolveVoterBudgetUnit } from './resolveVoterBudgetUnit';
import { processDecisionProcessSchema } from './schemaRegistry';
import { validateVoteBudget, validateVoteSelection } from './schemaValidators';
import type { PhaseInstanceData } from './schemas/instanceData';
import {
  getVoterBudget,
  getVoterCostField,
  getVoterEnrolment,
  isRankedVoting,
  isVotingPhase,
} from './utils/phaseSettings';
import { isVoterEnrolled } from './voterEnrolment';

type BallotSelections = NonNullable<VoteData['selections']>;

export interface PhaseConfig {
  allowProposals: boolean;
  allowDecisions: boolean;
  maxVotesPerMember: number | undefined;
  voterBudget: number | undefined;
  voterCostField: string;
  ranked: boolean;
  enrolment: ReturnType<typeof getVoterEnrolment>;
  phaseId: string;
}

/** Extract voting/proposal rules for the current phase. */
export function getCurrentPhaseConfig(processInstance: {
  phases: readonly PhaseInstanceData[];
  currentStateId: string | null;
}): PhaseConfig | undefined {
  const currentPhaseId = processInstance.currentStateId;

  if (!currentPhaseId) {
    return undefined;
  }

  const currentPhase = processInstance.phases.find(
    (p) =>
      p.phaseId === currentPhaseId ||
      // @ts-expect-error  Remove p.stateId in a migration before undoing p.stateId
      p.stateId === currentPhaseId,
  );

  if (!currentPhase) {
    return undefined;
  }

  return {
    allowProposals: currentPhase.rules?.proposals?.submit ?? false,
    allowDecisions: isVotingPhase(currentPhase),
    maxVotesPerMember: currentPhase.rules?.voting?.maxVotesPerMember,
    voterBudget: getVoterBudget(currentPhase),
    voterCostField: getVoterCostField(currentPhase),
    ranked: isRankedVoting(currentPhase),
    enrolment: getVoterEnrolment(currentPhase),
    phaseId: currentPhase.phaseId,
  };
}

export type VotingInstance = InstanceWithPhases<{
  instanceData: unknown;
  processId: string | null;
}>;

interface VoteCap {
  voterBudget: number;
  voterCostField: string;
  /** Undefined when the rules name a field the template no longer prices. */
  unit: AmountUnit | undefined;
}

// Undefined when the phase sets no cap.
async function getVoteCap({
  phaseConfig,
  processInstance,
}: {
  phaseConfig: PhaseConfig;
  processInstance: VotingInstance;
}): Promise<VoteCap | undefined> {
  if (phaseConfig.voterBudget === undefined) {
    return undefined;
  }

  return {
    voterBudget: phaseConfig.voterBudget,
    voterCostField: phaseConfig.voterCostField,
    unit: await resolveVoterBudgetUnit({
      instance: processInstance,
      phaseId: phaseConfig.phaseId,
      voterCostField: phaseConfig.voterCostField,
    }),
  };
}

type PricedBallot = Omit<VoteCap, 'unit'> & {
  unit: AmountUnit;
  costs: ProposalCosts;
};

// Costs come from the live fragments; skipped entirely when no cap applies.
async function getBallotPricing({
  phaseConfig,
  processInstance,
  eligibleProposals,
  selectedProposalIds,
}: {
  phaseConfig: PhaseConfig;
  processInstance: VotingInstance & { id: string };
  eligibleProposals: Array<{
    id: string;
    proposalData: unknown;
    formSchemaId: string | null;
  }>;
  selectedProposalIds: string[];
}): Promise<PricedBallot | undefined> {
  const cap = await getVoteCap({ phaseConfig, processInstance });

  if (!cap) {
    return undefined;
  }

  const { unit, ...rest } = cap;

  // Fail closed: an uncapped ballot on a capped phase is the worse outcome.
  if (!unit) {
    logger.warn(
      'Voting phase charges from a field the template does not price',
      {
        processInstanceId: processInstance.id,
        voterCostField: cap.voterCostField,
      },
    );
    throw new ValidationError(
      `Voting is misconfigured: "${cap.voterCostField}" is not a priced field on the proposal template.`,
    );
  }

  const selected = new Set(selectedProposalIds);
  const selectedProposals = eligibleProposals.filter((p) => selected.has(p.id));
  const costs = await getProposalCostsByForm({
    instanceData: processInstance.instanceData,
    processId: processInstance.processId,
    proposals: selectedProposals,
    voterCostField: cap.voterCostField,
    unreadable: 'throw',
  });

  return {
    ...rest,
    unit,
    costs: getAmountsInUnit({
      proposals: selectedProposals,
      costs,
      unit,
      voterCostField: cap.voterCostField,
      unreadable: 'throw',
    }),
  };
}

export async function getVotingInstance(processInstanceId: string) {
  const processInstance = await db.query.processInstances.findFirst({
    where: { id: processInstanceId },
    columns: {
      id: true,
      profileId: true,
      ownerProfileId: true,
      processId: true,
      instanceData: true,
      currentStateId: true,
      status: true,
    },
  });

  if (!processInstance) {
    throw new NotFoundError('Process instance', processInstanceId);
  }

  return resolvePhases({ instance: processInstance });
}

/**
 * Checks a ballot against the phase's rules with the validators every channel
 * shares, and prices it. Returns the problems instead of throwing, so a caller
 * can tell a selection problem from a budget one.
 */
export async function checkBallot({
  selectedProposalIds,
  phaseConfig,
  processInstance,
  eligibleProposals,
}: {
  /** In rank order when the phase is ranked. */
  selectedProposalIds: string[];
  phaseConfig: PhaseConfig;
  processInstance: VotingInstance & { id: string };
  eligibleProposals: Array<{
    id: string;
    proposalData: unknown;
    formSchemaId: string | null;
  }>;
}): Promise<{
  selectionErrors: string[];
  budgetErrors: string[];
  pricing: PricedBallot | undefined;
  selections: BallotSelections;
  totalCost: number;
}> {
  const selection = validateVoteSelection(
    selectedProposalIds,
    phaseConfig.maxVotesPerMember,
    eligibleProposals.map((p) => p.id),
  );

  const pricing = await getBallotPricing({
    phaseConfig,
    processInstance,
    eligibleProposals,
    selectedProposalIds,
  });

  const budget = validateVoteBudget(selectedProposalIds, pricing);

  const selections = selectedProposalIds.map((proposalId, index) => ({
    proposalId,
    cost: pricing?.costs.get(proposalId) ?? null,
    ...(phaseConfig.ranked && { rank: index + 1 }),
  }));

  return {
    selectionErrors: selection.errors,
    budgetErrors: budget.errors,
    pricing,
    selections,
    totalCost: budget.totalCost,
  };
}

// Runs both caps so the voter sees every problem at once.
async function getValidatedBallot(
  input: Parameters<typeof checkBallot>[0],
): Promise<{
  pricing: PricedBallot | undefined;
  selections: BallotSelections;
  totalCost: number;
}> {
  const { selectionErrors, budgetErrors, pricing, selections, totalCost } =
    await checkBallot(input);
  const errors = [...selectionErrors, ...budgetErrors];

  if (errors.length > 0) {
    throw new ValidationError(`Invalid vote selection: ${errors.join(', ')}`);
  }

  return { pricing, selections, totalCost };
}

/** The stored `vote_data` of a checked ballot, whichever channel cast it. */
export function buildVoteData({
  schemaVersion,
  schemaType,
  submissionMetadata,
  signerId,
  selectedProposalIds,
  pricing,
  selections,
  totalCost,
}: {
  schemaVersion: string;
  schemaType: string;
  submissionMetadata: Omit<VoteData['submissionMetadata'], 'timestamp'>;
  /** Who the signature binds the ballot to: the voter, or the scan it was read from. */
  signerId: string;
  selectedProposalIds: string[];
} & Awaited<ReturnType<typeof getValidatedBallot>>): VoteData {
  return {
    schemaVersion,
    schemaType,
    submissionMetadata: {
      timestamp: new Date().toISOString(),
      ...submissionMetadata,
    },
    validationSignature: createVoteSignature(selectedProposalIds, signerId),
    selections,
    ...(pricing && {
      voterBudget: pricing.voterBudget,
      voterCostField: pricing.voterCostField,
      costUnit: pricing.unit,
      totalCost,
    }),
  };
}

export function buildVotingSchemaResult(phaseConfig: PhaseConfig) {
  const result = processDecisionProcessSchema({
    allowProposals: phaseConfig.allowProposals,
    allowDecisions: phaseConfig.allowDecisions,
    instanceData: { maxVotesPerMember: phaseConfig.maxVotesPerMember },
    schemaType: 'simple',
  });

  if (!result.isValid || !result.votingConfig) {
    throw new ValidationError('Invalid process schema');
  }

  return { ...result, votingConfig: result.votingConfig };
}

export type CustomData = Record<string, unknown>;

export interface SubmitVoteInput {
  processInstanceId: string;
  selectedProposalIds: string[];
  schemaVersion?: string;
  customData?: CustomData;
  authUserId: string;
}

export interface GetVotingStatusInput {
  processInstanceId: string;
}

export interface ValidateVoteSelectionInput {
  processInstanceId: string;
  selectedProposalIds: string[];
  authUserId: string;
}

export interface VoteSubmissionResult {
  id: string;
  processInstanceId: string;
  submittedByProfileId: string;
  /** In rank order when `ranked`. */
  selectedProposalIds: string[];
  /** Whether the ballot was cast on a ranked phase; outlives the phase itself. */
  ranked: boolean;
  createdAt: Date;
  signature: string | null;
  schemaVersion: string;
  schemaType: string;
}

export interface VotingStatusResult {
  hasVoted: boolean;
  voteSubmission: VoteSubmissionResult | null;
  selectedProposals: Array<{
    id: string;
    title: string;
    schemaSpecificDisplay?: any;
  }> | null;
  votingConfiguration: {
    allowDecisions: boolean;
    maxVotesPerMember: number | undefined;
    voterBudget: number | undefined;
    voterCostField: string | undefined;
    costUnit: AmountUnit | undefined;
    ranked: boolean;
    schemaType: string;
    isReadOnly: boolean;
  };
}

export interface VoteValidationResult {
  isValid: boolean;
  errors: string[];
  maxVotesAllowed: number;
  schemaConstraints: {
    schemaType: string;
    allowDecisions: boolean;
    additionalValidation?: any;
  };
  proposalValidation: Array<{
    proposalId: string;
    isValid: boolean;
    errors: string[];
  }>;
}

const createVoteSignature = (proposalIds: string[], userId: string): string => {
  const data = {
    // `sort` mutates; the caller relies on submission order.
    proposalIds: [...proposalIds].sort(),
    userId,
    timestamp: new Date().toISOString(),
  };

  return Buffer.from(JSON.stringify(data)).toString('base64');
};

export const submitVote = async ({
  data,
  authUserId,
  source = 'web',
}: {
  data: SubmitVoteInput;
  authUserId: string;
  /** The channel the voter cast the ballot on. */
  source?: Extract<VoteSource, 'web' | 'sms'>;
}): Promise<VoteSubmissionResult> => {
  if (!authUserId) {
    throw new UnauthorizedError('User must be authenticated');
  }

  try {
    const profileId = await getIndividualProfileId(authUserId);

    const processInstance = await getVotingInstance(data.processInstanceId);

    if (!processInstance.profileId) {
      throw new NotFoundError('Decision profile', data.processInstanceId);
    }

    // Check user permissions
    await assertProfileAccess({
      user: { id: authUserId },
      profileId: processInstance.profileId,
      permissions: [
        { decisions: permission.ADMIN },
        { decisions: decisionPermission.VOTE },
      ],
    });

    assertDecisionOpen({ status: processInstance.status });

    const phaseConfig = getCurrentPhaseConfig(processInstance);

    if (!phaseConfig) {
      throw new ValidationError('Current state not found');
    }

    const schemaResult = buildVotingSchemaResult(phaseConfig);
    const { votingConfig } = schemaResult;

    if (!votingConfig.allowDecisions) {
      throw new ValidationError(
        'Voting is not currently allowed for this process',
      );
    }

    if (phaseConfig.enrolment) {
      const enrolment = await db.query.decisionVoterEnrolments.findFirst({
        where: { processInstanceId: data.processInstanceId, profileId },
      });

      if (!isVoterEnrolled(enrolment)) {
        throw new VoterNotEnrolledError();
      }

      await assertSelectionsInDistrict({
        taxonomyTermId: enrolment?.taxonomyTermId ?? null,
        selectedProposalIds: data.selectedProposalIds,
      });
    }

    // Check if user has already voted
    const existingVote = await db.query.decisionsVoteSubmissions.findFirst({
      where: {
        processInstanceId: data.processInstanceId,
        submittedByProfileId: profileId,
      },
    });

    if (existingVote) {
      throw new ValidationError(
        'User has already submitted a vote for this process',
      );
    }

    const filter = await getBallotProposalFilter({ instance: processInstance });
    const distinctSelectedIds = [...new Set(data.selectedProposalIds)];
    const eligibleProposals =
      filter.isEmpty || distinctSelectedIds.length === 0
        ? []
        : await db.query.proposals.findMany({
            where: {
              id: { in: distinctSelectedIds },
              RAW: (t) => filter.where(t) ?? sql`false`,
            },
          });
    const eligibleProposalIds = eligibleProposals.map((p) => p.id);

    // Check if all selected proposals are eligible
    const hasIneligibleSelections = data.selectedProposalIds.some(
      (id) => !eligibleProposalIds.includes(id),
    );

    if (hasIneligibleSelections) {
      throw new ValidationError(
        'Some of your selections are not eligible for voting.',
      );
    }

    const { pricing, selections, totalCost } = await getValidatedBallot({
      selectedProposalIds: data.selectedProposalIds,
      phaseConfig,
      processInstance,
      eligibleProposals,
    });

    // Create vote submission record
    const voteData = buildVoteData({
      schemaVersion: data.schemaVersion || '1.0.0',
      schemaType: schemaResult.schemaType,
      submissionMetadata: { userAgent: 'unknown' },
      signerId: profileId,
      selectedProposalIds: data.selectedProposalIds,
      pricing,
      selections,
      totalCost,
    });

    // Use transaction to create vote submission and join table entries
    const result = await db.transaction(async (tx) => {
      await assertDecisionOpenForWrite({
        tx,
        instanceId: data.processInstanceId,
      });

      // Create the vote submission
      const [voteSubmission] = await tx
        .insert(decisionsVoteSubmissions)
        .values({
          processInstanceId: data.processInstanceId,
          submittedByProfileId: profileId,
          source,
          voteData,
          customData: data.customData,
          signature: voteData.validationSignature,
        })
        .returning();

      if (!voteSubmission) {
        throw new CommonError('Failed to create vote submission');
      }

      // Create join table entries for selected proposals
      const voteProposalEntries = data.selectedProposalIds.map(
        (proposalId, index) => ({
          voteSubmissionId: voteSubmission.id,
          proposalId,
          rank: phaseConfig.ranked ? index + 1 : null,
        }),
      );

      await tx.insert(decisionsVoteProposals).values(voteProposalEntries);

      return {
        voteSubmission,
        selectedProposalIds: data.selectedProposalIds,
      };
    });

    try {
      waitUntil(
        trackUserVoted(authUserId, result.voteSubmission.processInstanceId),
      );
    } catch (err) {
      // waitUntil can throw synchronously off-Vercel (no request context).
      // Swallow here so analytics never causes "Failed to submit vote".
      logger.error('Failed to schedule user_voted tracking', { error: err });
    }

    return {
      id: result.voteSubmission.id,
      processInstanceId: result.voteSubmission.processInstanceId,
      submittedByProfileId: profileId,
      selectedProposalIds: result.selectedProposalIds,
      ranked: phaseConfig.ranked,
      createdAt: new Date(result.voteSubmission.createdAt!),
      signature: result.voteSubmission.signature || null,
      schemaVersion: voteData.schemaVersion,
      schemaType: voteData.schemaType,
    };
  } catch (error) {
    if (error instanceof CommonError) {
      throw error;
    }
    logger.error('Error submitting vote', { error });
    throw new CommonError('Failed to submit vote');
  }
};

export const getVotingStatus = async ({
  data,
  user,
}: {
  data: GetVotingStatusInput;
  user: User | undefined;
}): Promise<VotingStatusResult> => {
  try {
    // Public / anonymous callers have no individual profile (→ no ballot).
    let profileId: string | undefined;
    if (user) {
      try {
        profileId = await getIndividualProfileId(user.id);
      } catch {
        profileId = undefined;
      }
    }

    const processInstance = await getVotingInstance(data.processInstanceId);

    await assertInstanceProfileAccess({
      user,
      instance: processInstance,
      profilePermissions: { decisions: permission.READ },
      orgFallbackPermissions: [{ decisions: permission.READ }],
    });

    const phaseConfig = getCurrentPhaseConfig(processInstance);

    if (!phaseConfig) {
      throw new ValidationError('Current state not found');
    }

    const schemaResult = buildVotingSchemaResult(phaseConfig);
    const { votingConfig } = schemaResult;

    // Check if user has voted
    // The ballot and the cap don't depend on each other.
    const [voteSubmission, cap] = await Promise.all([
      profileId
        ? db.query.decisionsVoteSubmissions.findFirst({
            where: {
              processInstanceId: data.processInstanceId,
              submittedByProfileId: profileId,
            },
            with: {
              voteProposals: {
                // Postgres sorts NULLs last, so unranked ballots keep creation order.
                orderBy: { rank: 'asc', createdAt: 'asc' },
                with: {
                  proposal: {
                    with: {
                      profile: {
                        columns: {
                          name: true,
                        },
                      },
                    },
                  },
                },
              },
            },
          })
        : null,
      getVoteCap({ phaseConfig, processInstance }),
    ]);

    let selectedProposals = null;
    let selectedProposalIds: string[] = [];

    if (voteSubmission) {
      // Get proposal details from the join table
      selectedProposalIds = voteSubmission.voteProposals.map(
        (vp) => vp.proposalId,
      );
      selectedProposals = voteSubmission.voteProposals.map((vp) => ({
        id: vp.proposal.id,
        title: vp.proposal.profile?.name || 'Untitled',
        schemaSpecificDisplay: (vp.proposal.proposalData as any)
          ?.schemaSpecificDisplay,
      }));
    }

    return {
      hasVoted: !!voteSubmission,
      // Found by `profileId`, so the row is this voter's.
      voteSubmission:
        voteSubmission && profileId
          ? {
              id: voteSubmission.id,
              processInstanceId: voteSubmission.processInstanceId,
              submittedByProfileId: profileId,
              selectedProposalIds,
              ranked: voteSubmission.voteProposals.some(
                ({ rank }) => rank != null,
              ),
              createdAt: new Date(voteSubmission.createdAt!),
              signature: voteSubmission.signature,
              schemaVersion: voteSubmission.voteData.schemaVersion,
              schemaType: voteSubmission.voteData.schemaType,
            }
          : null,
      selectedProposals,
      votingConfiguration: {
        allowDecisions: votingConfig.allowDecisions,
        maxVotesPerMember: votingConfig.maxVotesPerMember,
        voterBudget: cap?.voterBudget,
        voterCostField: cap?.voterCostField,
        costUnit: cap?.unit,
        ranked: phaseConfig.ranked,
        schemaType: schemaResult.schemaType,
        isReadOnly:
          !!voteSubmission ||
          !votingConfig.allowDecisions ||
          isDecisionClosed({ status: processInstance.status }),
      },
    };
  } catch (error) {
    if (error instanceof CommonError) {
      throw error;
    }
    logger.error('Error getting voting status', { error });
    throw new CommonError('Failed to get voting status');
  }
};

async function assertSelectionsInDistrict({
  taxonomyTermId,
  selectedProposalIds,
}: {
  taxonomyTermId: string | null;
  selectedProposalIds: string[];
}): Promise<void> {
  if (!taxonomyTermId || selectedProposalIds.length === 0) {
    return;
  }

  const tagged = await db.query.proposalCategories.findMany({
    where: {
      taxonomyTermId,
      proposalId: { in: selectedProposalIds },
    },
    columns: { proposalId: true },
  });
  const inDistrict = new Set(tagged.map((row) => row.proposalId));

  if (selectedProposalIds.some((id) => !inDistrict.has(id))) {
    throw new VoteOutsideDistrictError();
  }
}
