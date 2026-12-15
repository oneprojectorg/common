import { useFeatureFlag } from '@/hooks/useFeatureFlag';
import { useRequiredUser } from '@/utils/UserProvider';

export const useCanInviteNewOrganizations = () => {
  const { user } = useRequiredUser();
  const isFlagEnabled = useFeatureFlag('invite_admin_user');

  return (
    isFlagEnabled || Boolean(user.currentOrganization?.networkOrganization)
  );
};
