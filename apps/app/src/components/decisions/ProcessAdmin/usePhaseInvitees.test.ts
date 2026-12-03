// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { usePhaseInvitees, usePhaseInviteesStore } from './usePhaseInvitees';

afterEach(() => {
  usePhaseInviteesStore.setState({ phases: {} });
});

describe('usePhaseInvitees', () => {
  it('adds an address once when two writes land in the same render', () => {
    usePhaseInviteesStore.setState({
      phases: {
        'instance-1:review': {
          isInviteOnly: true,
          invitees: [
            {
              email: 'ada@example.org',
              status: 'joined',
              at: '2026-01-01T12:00:00.000Z',
            },
          ],
        },
      },
    });
    const { result } = renderHook(() =>
      usePhaseInvitees({ processInstanceId: 'instance-1', phaseId: 'vote' }),
    );

    let copied = -1;
    act(() => {
      result.current.invite({ email: 'Ada@Example.org' });
      copied = result.current.copyFrom('review');
    });

    expect(result.current.invitees.map((invitee) => invitee.email)).toEqual([
      'ada@example.org',
    ]);
    expect(copied).toBe(0);
  });
});
