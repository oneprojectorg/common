import { Profile } from '@op/api/encoders';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@op/sense/Dialog';

import { useTranslations } from '@/lib/i18n';

import type { User } from '../types';
import { UpdateProfileForm } from './UpdateProfileForm';

export const UpdateProfileModal = ({
  authUserId,
  profile,
  isOpen,
  onOpenChange,
  onSuccess,
}: {
  authUserId: User['authUserId'];
  profile: Profile;
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  onSuccess?: () => void;
}) => {
  const t = useTranslations('profile');

  return (
    <Dialog open={isOpen} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t('editTitle')}</DialogTitle>
        </DialogHeader>
        <UpdateProfileForm
          authUserId={authUserId}
          profile={profile}
          onSuccess={() => {
            onSuccess?.();
            onOpenChange(false);
          }}
          className="p-6"
        />
      </DialogContent>
    </Dialog>
  );
};
