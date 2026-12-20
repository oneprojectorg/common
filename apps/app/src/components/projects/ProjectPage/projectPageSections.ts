import type { ProjectWithAccess } from '@op/api/encoders';
import { PAGE_LIMIT } from '@op/common/client';

export const PROJECT_TABS = ['overview', 'followers'] as const;

export type ProjectTab = (typeof PROJECT_TABS)[number];

// A viewer who can edit sees each side section, also an empty one, so they
// know what to fill. Other viewers see a section only when it has content.

export const isLocationSectionShown = ({
  location,
  canEdit,
}: {
  location: ProjectWithAccess['location'];
  canEdit: boolean;
}): boolean => canEdit || location !== null;

export const isAboutSectionShown = ({
  hasContent,
  canEdit,
}: {
  hasContent: boolean;
  canEdit: boolean;
}): boolean => canEdit || hasContent;

export const isStewardsSectionShown = ({
  stewardCount,
  canEdit,
}: {
  stewardCount: number;
  canEdit: boolean;
}): boolean => canEdit || stewardCount > 0;

/**
 * The stewards that accepted, and the organizations that were asked and did
 * not accept yet. Each keeps the server's order.
 */
export const getProjectStewardGroups = (
  stewards: ProjectWithAccess['stewards'],
): {
  accepted: ProjectWithAccess['stewards'];
  pending: ProjectWithAccess['stewards'];
} => ({
  accepted: stewards.filter(({ acceptedAt }) => acceptedAt !== null),
  pending: stewards.filter(({ acceptedAt }) => acceptedAt === null),
});

/**
 * The asks the viewer sees: every one for a project Admin, else only those
 * the viewer may answer.
 */
export const getVisiblePendingStewards = ({
  pending,
  canEdit,
  answerableStewardProfileIds,
}: {
  pending: ProjectWithAccess['stewards'];
  canEdit: boolean;
  answerableStewardProfileIds: string[];
}): ProjectWithAccess['stewards'] =>
  canEdit
    ? pending
    : pending.filter(({ id }) => answerableStewardProfileIds.includes(id));

/** The stewards the viewer may post an update as, in the stewards' order. */
export const getUpdateAuthors = ({
  stewards,
  updateAuthorProfileIds,
}: Pick<
  ProjectWithAccess,
  'stewards' | 'updateAuthorProfileIds'
>): ProjectWithAccess['stewards'] =>
  stewards.filter(({ id }) => updateAuthorProfileIds.includes(id));

/** A project made from scratch did not come from a decision process. */
export const isFromScratch = ({
  processInstanceId,
}: Pick<ProjectWithAccess, 'processInstanceId'>): boolean =>
  processInstanceId === null;

/** The input of the followers' first page. The server prefetches it. */
export const getProjectFollowersInput = (projectId: string) => ({
  projectId,
  limit: PAGE_LIMIT.md,
});

/** The input of the History card's first page. The server prefetches it. */
export const getProjectHistoryInput = (projectId: string) => ({
  projectId,
  limit: PAGE_LIMIT.sm,
});

/**
 * The stored website as a link target, or null when it is not an http(s) URL.
 * The value is user input, so a `javascript:` URL must not become a link.
 */
export const getSafeWebsiteUrl = (website: string | null): string | null => {
  if (!website) {
    return null;
  }

  try {
    const url = new URL(website);
    return url.protocol === 'http:' || url.protocol === 'https:'
      ? url.toString()
      : null;
  } catch {
    return null;
  }
};

export const isProjectTab = (value: unknown): value is ProjectTab =>
  PROJECT_TABS.some((tab) => tab === value);
