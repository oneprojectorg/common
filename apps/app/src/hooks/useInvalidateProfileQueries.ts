import { trpc } from '@op/api/client';

export const useInvalidateProfileQueries = () => {
  const utils = trpc.useUtils();

  return ({ slug }: { slug: string }) => {
    void Promise.all([
      utils.account.getUserProfiles.invalidate(),
      utils.profile.list.invalidate(),
      utils.profile.search.invalidate(),
      utils.profile.listUsers.invalidate(),
      utils.organization.listUsers.invalidate(),
      utils.organization.listPosts.invalidate(),
      utils.decision.listDecisionProfiles.invalidate(),
    ]);

    return Promise.all([
      utils.account.getMyAccount.invalidate(),
      utils.profile.getBySlug.invalidate({ slug }),
    ]);
  };
};
