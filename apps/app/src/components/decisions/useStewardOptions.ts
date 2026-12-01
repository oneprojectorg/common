'use client';

import { trpc } from '@op/api/client';
import { useMemo } from 'react';

export interface StewardOption {
  id: string;
  name: string;
  avatarImageName?: string | null;
}

interface CurrentSteward {
  id: string;
  name: string | null;
  avatarImage?: { name?: string | null } | null;
}

/** The caller's own profile and the organizations they administer, plus the current steward so a control never shows a blank. */
export function useStewardOptions(currentSteward?: CurrentSteward | null) {
  const [{ items: userProfiles }] =
    trpc.account.getUserProfiles.useSuspenseQuery();

  const options = useMemo(() => {
    const items: StewardOption[] = userProfiles.map((profile) => ({
      id: profile.id,
      name: profile.name,
      avatarImageName: profile.avatarImage?.name,
    }));
    if (
      currentSteward &&
      !items.some((item) => item.id === currentSteward.id)
    ) {
      items.push({
        id: currentSteward.id,
        name: currentSteward.name ?? '',
        avatarImageName: currentSteward.avatarImage?.name,
      });
    }
    return items;
  }, [userProfiles, currentSteward]);

  return { userProfiles, options };
}
