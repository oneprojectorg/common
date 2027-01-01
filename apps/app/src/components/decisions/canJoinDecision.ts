import type { DecisionAccess } from '@op/api/encoders';

/** One rule for every surface that offers Join, so none drifts to a single permission. */
export const canJoinDecision = (
  access: Pick<DecisionAccess, 'submitProposals' | 'vote'> | null | undefined,
): boolean => access?.submitProposals === true || access?.vote === true;
