/** New proposals take the current phase's form; until the server counts them, being the launched decision's current phase stands in for having any. */
export function isPhaseFormInUse({
  isDraft,
  isCurrentState,
}: {
  isDraft: boolean;
  isCurrentState: boolean;
}) {
  return !isDraft && isCurrentState;
}
