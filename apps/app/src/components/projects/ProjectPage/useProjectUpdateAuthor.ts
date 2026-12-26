import { create } from 'zustand';

import type { ProjectSteward } from './ProjectStewardLink';

/**
 * The steward organization the person last chose in "Post as", by project id.
 * Kept outside the page so replies, archive and restore act as the same one.
 */
const useProjectUpdateAuthorStore = create<{
  authorProfileIds: Record<string, string>;
  setAuthorProfileId: (projectId: string, authorProfileId: string) => void;
}>((set) => ({
  authorProfileIds: {},
  setAuthorProfileId: (projectId, authorProfileId) =>
    set((state) => ({
      authorProfileIds: {
        ...state.authorProfileIds,
        [projectId]: authorProfileId,
      },
    })),
}));

/**
 * The steward organization the person acts as on the project: the one they
 * last chose in "Post as", or else the first. Undefined when they may post
 * as none, so they act as themselves.
 */
export const useProjectUpdateAuthor = <TAuthor extends ProjectSteward>({
  projectId,
  authors,
}: {
  projectId: string;
  /** The steward organizations the person may post an update as. */
  authors: TAuthor[];
}): {
  author?: TAuthor;
  setAuthorProfileId: (authorProfileId: string) => void;
} => {
  const chosenProfileId = useProjectUpdateAuthorStore(
    (state) => state.authorProfileIds[projectId],
  );
  const setStoredAuthorProfileId = useProjectUpdateAuthorStore(
    (state) => state.setAuthorProfileId,
  );

  return {
    author: authors.find(({ id }) => id === chosenProfileId) ?? authors[0],
    setAuthorProfileId: (authorProfileId) =>
      setStoredAuthorProfileId(projectId, authorProfileId),
  };
};
