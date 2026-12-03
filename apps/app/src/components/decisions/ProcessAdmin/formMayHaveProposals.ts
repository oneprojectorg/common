/**
 * Whether proposals may already use this phase's form, so saving a change reaches them.
 * New proposals take the form of the current phase; until the server can count them,
 * being the launched decision's current phase stands in for having any.
 */
export function formMayHaveProposals({
  isDraft,
  isCurrentPhase,
}: {
  isDraft: boolean;
  isCurrentPhase: boolean;
}) {
  return !isDraft && isCurrentPhase;
}
