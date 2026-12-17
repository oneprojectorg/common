import type { DecisionAccess } from '@op/api/encoders';

/**
 * Whether the viewer's access on a decision admits Like/Follow.
 *
 * Mirrors the server's OR: `assertPostWriteAccess` admits `{ profile: ADMIN }`
 * or `{ decisions: SUBMIT_PROPOSALS }`, so an admin without an explicit
 * submitter role can still engage. Both the browse card and the proposal page
 * read this — the two gates drifted before, and the page hid controls the API
 * would have accepted.
 */
export const canEngageWithProposals = (
  access?: Pick<DecisionAccess, 'admin' | 'submitProposals'> | null,
) => access?.submitProposals === true || access?.admin === true;
