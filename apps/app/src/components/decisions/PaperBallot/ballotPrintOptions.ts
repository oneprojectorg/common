import type { ExternalBallotOptions } from '@op/api/encoders';

/** A category with no proposals has no ballot to print. */
export const getPrintableCategories = ({ categories }: ExternalBallotOptions) =>
  categories.filter(({ proposalCount }) => proposalCount > 0);

/** A ballot can print now: for the whole decision, or for one category at least. */
export const canPrintBallots = (options: ExternalBallotOptions): boolean =>
  options.blocker === null &&
  (options.categories.length === 0 ||
    getPrintableCategories(options).length > 0);
