import { textOrNull } from '@/utils/textOrNull';
import { trpc } from '@op/api/client';
import type { Profile } from '@op/api/encoders';
import { ReactNode, forwardRef } from 'react';

import { BaseUpdateProfileForm, FormFields } from './BaseUpdateProfileForm';

export const UpdateProfileForm = forwardRef<
  HTMLFormElement,
  {
    profile: Profile;
    onSuccess: () => void;
    className?: string;
  }
>(({ profile, onSuccess, className }, ref): ReactNode => {
  const updateProfile = trpc.account.updateUserProfile.useMutation();

  const handleSubmit = async (value: FormFields) => {
    await updateProfile.mutateAsync({
      name: value.fullName,
      bio: textOrNull(value.title),
      pronouns:
        value.pronouns === 'custom'
          ? value.customPronouns
          : value.pronouns || undefined,
      email: value.email || undefined,
      website: value.website || undefined,
      focusAreas: value.focusAreas || undefined,
    });
  };

  return (
    <BaseUpdateProfileForm
      ref={ref}
      profile={profile}
      onSuccess={onSuccess}
      className={className}
      formId="update-profile-form"
      onSubmit={handleSubmit}
      isSubmitting={updateProfile.isPending}
    />
  );
});

UpdateProfileForm.displayName = 'UpdateProfileForm';
