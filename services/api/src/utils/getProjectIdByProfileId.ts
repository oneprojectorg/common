import { db } from '@op/db/client';

/** The project that owns a profile, or null for a profile of another type. */
export const getProjectIdByProfileId = async ({
  profileId,
}: {
  profileId: string;
}): Promise<string | null> => {
  const project = await db.query.projects.findFirst({
    where: { profileId },
    columns: { id: true },
  });

  return project?.id ?? null;
};
