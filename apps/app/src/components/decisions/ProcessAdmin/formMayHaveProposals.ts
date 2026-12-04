/** New proposals take the current phase's form; until the server counts them, being the launched decision's current phase stands in for having any. */
export function formMayHaveProposals({
  isDraft,
  isCurrentPhase,
}: {
  isDraft: boolean;
  isCurrentPhase: boolean;
}) {
  return !isDraft && isCurrentPhase;
}
