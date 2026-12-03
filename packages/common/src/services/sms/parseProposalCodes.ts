const PROPOSAL_CODE_PATTERN = /^\d{3,10}$/;

export const isProposalCode = (text: string): boolean =>
  PROPOSAL_CODE_PATTERN.test(text);

export const parseProposalCodes = (body: string): number[] | null => {
  const tokens = body.split(/[\s,]+/).filter(Boolean);
  if (tokens.length === 0 || !tokens.every((token) => isProposalCode(token))) {
    return null;
  }
  return [...new Set(tokens.map(Number))];
};
