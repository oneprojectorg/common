import { trpc } from '@op/api/client';

export const useInvalidateProfileQueries = () => {
  const utils = trpc.useUtils();

  return ({ slug }: { slug: string }) =>
    Promise.all([
      utils.account.getMyAccount.invalidate(),
      utils.account.getUserProfiles.invalidate(),
      utils.profile.getBySlug.invalidate({ slug }),
      utils.profile.list.invalidate(),
      utils.decision.listDecisionProfiles.invalidate(),
    ]);
};
