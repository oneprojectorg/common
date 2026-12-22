import type { DecisionAccess } from '@op/api/encoders';

/**
 * Whether a visitor without an account may take part: on a public decision
 * its Public role grants submitting or voting, and the header offers Join
 * (an account claim) in place of Log in. One rule for every surface that
 * shows the button, so none of them drifts to a single permission.
 */
export const canJoinDecision = (
  access: Pick<DecisionAccess, 'submitProposals' | 'vote'> | null | undefined,
): boolean => access?.submitProposals === true || access?.vote === true;
