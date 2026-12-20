// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { useProjectUpdateAuthor } from './useProjectUpdateAuthor';

const makeSteward = (id: string) => ({
  id,
  name: `Organization ${id}`,
  slug: id,
  bio: null,
  avatarImage: null,
});

const FIRST = makeSteward('first');
const SECOND = makeSteward('second');

describe('useProjectUpdateAuthor', () => {
  it('acts as the first organization until the person chooses another', () => {
    const { result } = renderHook(() =>
      useProjectUpdateAuthor({
        projectId: 'project-first-choice',
        authors: [FIRST, SECOND],
      }),
    );

    expect(result.current.author).toBe(FIRST);
  });

  it('keeps the last choice for the project, and for no other project', () => {
    const { result } = renderHook(() => ({
      chosen: useProjectUpdateAuthor({
        projectId: 'project-chosen',
        authors: [FIRST, SECOND],
      }),
      other: useProjectUpdateAuthor({
        projectId: 'project-other',
        authors: [FIRST, SECOND],
      }),
    }));

    act(() => result.current.chosen.setAuthorProfileId(SECOND.id));

    expect(result.current.chosen.author).toBe(SECOND);
    expect(result.current.other.author).toBe(FIRST);
  });

  it('falls back to the first when the chosen one is no longer an author', () => {
    const { result, rerender } = renderHook(
      ({ authors }) =>
        useProjectUpdateAuthor({ projectId: 'project-removed', authors }),
      { initialProps: { authors: [FIRST, SECOND] } },
    );

    act(() => result.current.setAuthorProfileId(SECOND.id));
    rerender({ authors: [FIRST] });

    expect(result.current.author).toBe(FIRST);
  });

  it('acts as no organization when the person may post as none', () => {
    const { result } = renderHook(() =>
      useProjectUpdateAuthor({ projectId: 'project-none', authors: [] }),
    );

    expect(result.current.author).toBeUndefined();
  });
});
