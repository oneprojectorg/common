import type { trpc } from '@op/api/client';

type ApiClient = ReturnType<typeof trpc.useUtils>['client'];

/**
 * Sign, PUT and record, as `useProfileImageUpload` does, without its preview URL
 * and its toast. The wizard calls it after create, when the profile exists, and
 * each caller decides what a failure means.
 */
export async function uploadProjectCover({
  client,
  profileId,
  file,
}: {
  client: ApiClient;
  profileId: string;
  file: File;
}) {
  const signed = await client.profile.signProfileImageUploadUrl.mutate({
    profileId,
    imageType: 'banner',
    fileName: file.name,
  });

  const response = await fetch(signed.signedUrl, {
    method: 'PUT',
    headers: { 'Content-Type': file.type },
    body: file,
  });

  if (!response.ok) {
    throw new Error(`Cover photo upload failed with status ${response.status}`);
  }

  await client.profile.saveProfileImage.mutate({
    profileId,
    imageType: 'banner',
    storagePath: signed.storagePath,
    mimeType: file.type,
  });
}
