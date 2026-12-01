import { useProfileImageUpload } from '@/hooks/useProfileImageUpload';
import { getPublicUrl } from '@/utils';
import type { Profile } from '@op/api/encoders';
import { zodUrl } from '@op/common/validation';
import { AvatarUploader } from '@op/sense/AvatarUploader';
import { BannerUploader } from '@op/sense/BannerUploader';
import { DialogFooter } from '@op/sense/Dialog';
import { Skeleton } from '@op/sense/Skeleton';
import { cn } from '@op/sense/lib/utils';
import { useRouter } from 'next/navigation';
import { ReactNode, Suspense, forwardRef } from 'react';
import { z } from 'zod';

import { useTranslations } from '@/lib/i18n';
import type { TranslateFn } from '@/lib/i18n';

import { FormContainer } from '../../../form/FormContainer';
import { useAppForm } from '../../../form/utils';
import type { Option } from '../../../multiSelectOption';
import { FocusAreasField } from '../FocusAreasField';

interface BaseUpdateProfileFormProps {
  profile: Profile;
  onSuccess: () => void;
  className?: string;
  formId?: string;
  onSubmit: (value: FormFields) => Promise<void>;
  onImageUploadSuccess?: () => void;
  isSubmitting?: boolean;
  placeholders?: {
    fullName?: string;
    title?: string;
    titleDescription?: string;
    email?: string;
    website?: string;
  };
}

export const BaseUpdateProfileForm = forwardRef<
  HTMLFormElement,
  BaseUpdateProfileFormProps
>(
  (
    {
      profile,
      onSuccess,
      className,
      formId = 'update-profile-form',
      onSubmit,
      onImageUploadSuccess,
      isSubmitting = false,
      placeholders,
    },
    ref,
  ): ReactNode => {
    const t = useTranslations();
    const router = useRouter();

    const profileId = profile.id;

    const handleImageUploadSuccess = () => {
      onImageUploadSuccess?.();
      router.refresh();
    };
    const avatarUpload = useProfileImageUpload({
      profileId,
      imageType: 'avatar',
      initialUrl: getPublicUrl(profile.avatarImage?.name) || undefined,
      onSuccess: handleImageUploadSuccess,
    });
    const bannerUpload = useProfileImageUpload({
      profileId,
      imageType: 'banner',
      initialUrl: getPublicUrl(profile.headerImage?.name) || undefined,
      onSuccess: handleImageUploadSuccess,
    });

    const form = useAppForm({
      defaultValues: {
        fullName: profile.name ?? '',
        title: profile.bio ?? '',
        pronouns: profile.individual?.pronouns
          ? ['he/him', 'she/her', 'they/them'].includes(
              profile.individual.pronouns,
            )
            ? profile.individual.pronouns
            : 'custom'
          : '',
        customPronouns:
          profile.individual?.pronouns &&
          !['he/him', 'she/her', 'they/them'].includes(
            profile.individual.pronouns,
          )
            ? profile.individual.pronouns
            : '',
        email: profile.email ?? '',
        website: profile.website ?? '',
        focusAreas: [] as Option[],
      },
      validators: {
        // @ts-expect-error - zodUrl is not returning the right type here
        onChange: createValidator(t),
        // @ts-expect-error - zodUrl is not returning the right type here
        onSubmit: createValidator(t),
      },
      onSubmit: async ({ value }: { value: FormFields }) => {
        await onSubmit(value);
        router.refresh();
        onSuccess();
      },
    });

    return (
      <form
        noValidate
        ref={ref}
        id={formId}
        onSubmit={(e) => {
          e.preventDefault();
          void form.handleSubmit();
        }}
        className="flex min-h-0 flex-1 flex-col"
      >
        <FormContainer
          className={cn('min-h-0 flex-1 overflow-y-auto', className)}
        >
          {/* Header Images */}
          <div className="relative w-full pb-12 sm:pb-20">
            <BannerUploader
              value={bannerUpload.url}
              onChange={bannerUpload.upload}
              uploading={bannerUpload.isUploading}
              error={bannerUpload.uploadError}
            />
            <AvatarUploader
              label={t('profile.pictureLabel')}
              className="absolute start-4 bottom-0 aspect-square size-20 sm:size-28"
              value={avatarUpload.url}
              onChange={avatarUpload.upload}
              uploading={avatarUpload.isUploading}
              error={avatarUpload.uploadError}
            />
          </div>
          <form.AppField
            name="fullName"
            children={(field) => (
              <field.TextField
                isRequired
                label={t('Name')}
                placeholder={
                  placeholders?.fullName ?? t('profile.fullNamePrompt')
                }
              />
            )}
          />
          <form.AppField
            name="title"
            children={(field) => (
              <field.TextField
                label={t('Headline')}
                description={
                  placeholders?.titleDescription ?? t('profile.headlineHint')
                }
                placeholder={
                  placeholders?.title ?? t('profile.headlinePlaceholder')
                }
              />
            )}
          />
          <form.AppField
            name="pronouns"
            children={(field) => (
              <field.Select
                label={t('profile.pronounsLabel')}
                placeholder={t('profile.pronounsPlaceholder')}
                options={[
                  { value: 'she/her', label: t('profile.pronounsSheHer') },
                  { value: 'he/him', label: t('profile.pronounsHeHim') },
                  { value: 'they/them', label: t('profile.pronounsTheyThem') },
                  { value: 'custom', label: t('profile.pronounsCustomOption') },
                ]}
              />
            )}
          />
          <form.Subscribe
            selector={(state) => state.values.pronouns}
            children={(pronouns) =>
              pronouns === 'custom' ? (
                <form.AppField
                  name="customPronouns"
                  children={(field) => (
                    <field.TextField
                      label={t('profile.customPronounsLabel')}
                      isRequired
                      placeholder={t('profile.customPronounsPlaceholder')}
                    />
                  )}
                />
              ) : null
            }
          />
          <form.AppField
            name="email"
            children={(field) => (
              <field.TextField
                label={t('Email')}
                isRequired
                type="email"
                placeholder={
                  placeholders?.email ?? t('profile.emailPlaceholder')
                }
              />
            )}
          />
          <form.AppField
            name="website"
            children={(field) => (
              <field.TextField
                label={t('Website')}
                placeholder={
                  placeholders?.website ?? t('profile.websitePlaceholder')
                }
                // Not `type="url"`: our zodUrl validation accepts a bare
                // domain (e.g. "venuecms.com") and auto-prefixes `https://`,
                // but the browser's native URL validation rejects the
                // scheme-less value and silently blocks form submission.
                // `inputMode` keeps the URL-optimized keyboard without that
                // native constraint.
                inputMode="url"
              />
            )}
          />
          {profileId && (
            <form.AppField
              name="focusAreas"
              children={(field) => (
                <Suspense fallback={<Skeleton className="h-8 w-full" />}>
                  <FocusAreasField profileId={profileId} field={field} />
                </Suspense>
              )}
            />
          )}
        </FormContainer>
        <DialogFooter>
          <form.Subscribe selector={(formState) => formState.isSubmitting}>
            {(isFormSubmitting) => (
              <form.SubmitButton
                className="sm:w-auto"
                loading={
                  isSubmitting ||
                  isFormSubmitting ||
                  avatarUpload.isUploading ||
                  bannerUpload.isUploading
                }
              >
                {t('Save')}
              </form.SubmitButton>
            )}
          </form.Subscribe>
        </DialogFooter>
      </form>
    );
  },
);

BaseUpdateProfileForm.displayName = 'BaseUpdateProfileForm';

// Translated validator used at runtime (errors via t()).
export const createValidator = (t: TranslateFn) =>
  z
    .object({
      fullName: z
        .string({
          error: t('profile.fullNamePrompt'),
        })
        .trim()
        .min(1, {
          error: t('profile.fullNamePrompt'),
        })
        .max(200, {
          error: t('maxLength200Error'),
        }),
      title: z
        .string()
        .trim()
        .max(200, {
          error: t('maxLength200Error'),
        }),
      pronouns: z.string().trim().optional(),
      customPronouns: z.string().trim().optional(),
      email: z
        .email({ error: t('validEmailError') })
        .trim()
        .refine((val) => val.length <= 255, {
          error: t('profile.emailTooLong'),
        }),
      website: zodUrl({
        error: t('validWebsiteError'),
      }),
      focusAreas: z
        .array(
          z.object({
            id: z.string(),
            label: z.string(),
          }),
        )
        .optional(),
    })
    .refine(
      (data) => {
        // If pronouns is "custom" require custom pronouns
        if (data.pronouns === 'custom') {
          return data.customPronouns && data.customPronouns.trim().length > 0;
        }
        return true;
      },
      {
        message: t('profile.customPronounsRequired'),
        path: ['customPronouns'],
      },
    );

// Untranslated fallback — the source of truth for the FormFields type and any
// external (non-React) callers that can't supply a `t`.
export const validator = z
  .object({
    fullName: z.string().trim().min(1).max(200),
    title: z.string().trim().max(200).optional(),
    pronouns: z.string().trim().optional(),
    customPronouns: z.string().trim().optional(),
    email: z
      .email()
      .trim()
      .refine((val) => val.length <= 255),
    website: zodUrl({ error: 'Enter a valid website address' }),
    focusAreas: z
      .array(
        z.object({
          id: z.string(),
          label: z.string(),
        }),
      )
      .optional(),
  })
  .refine(
    (data) => {
      if (data.pronouns === 'custom') {
        return data.customPronouns && data.customPronouns.trim().length > 0;
      }
      return true;
    },
    { path: ['customPronouns'] },
  );

export type FormFields = z.infer<typeof validator>;
