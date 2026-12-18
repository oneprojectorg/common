import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  PENDING_ENGAGEMENT_PARAM,
  clearPendingEngagementProof,
  decideResumeStep,
  joinPromptKeys,
  parseJoinParam,
  parsePendingEngagement,
  hasPendingEngagementProof,
  savePendingEngagementProof,
  serializePendingEngagement,
  withPendingEngagement,
  runResumeStep,
} from './pendingEngagement';

const profileId = '92bac10d-d6a6-4907-91b8-2f6f2f961afc';
const phaseId = 'submission';

describe('parseJoinParam', () => {
  it('stays closed without a join param', () => {
    expect(parseJoinParam(null)).toBeNull();
    expect(parseJoinParam('')).toBeNull();
  });

  it('opens the generic prompt for the legacy deep link', () => {
    expect(parseJoinParam('1')).toBe('generic');
  });

  it('opens the matching prompt for a like or follow trigger', () => {
    expect(parseJoinParam('like')).toBe('like');
    expect(parseJoinParam('follow')).toBe('follow');
  });

  it('falls back to the generic prompt for an unknown value', () => {
    expect(parseJoinParam('propose')).toBe('generic');
  });
});

describe('joinPromptKeys', () => {
  it('keeps the existing pair for the generic and like prompts', () => {
    expect(joinPromptKeys('generic')).toEqual({
      title: 'decisions.joinPromptTitle',
      description: 'decisions.joinPromptDescription',
    });
    expect(joinPromptKeys('like')).toEqual({
      title: 'decisions.joinPromptTitle',
      description: 'decisions.joinPromptDescription',
    });
  });

  it('gives the follow prompt its own pair', () => {
    expect(joinPromptKeys('follow')).toEqual({
      title: 'decisions.joinPromptFollowTitle',
      description: 'decisions.joinPromptFollowDescription',
    });
  });
});

describe('pending engagement codec', () => {
  it('round-trips a like and a follow with the phase it started in', () => {
    for (const action of ['like', 'follow'] as const) {
      const raw = serializePendingEngagement({ action, profileId, phaseId });
      expect(raw).toBe(`${action}:${profileId}:${phaseId}`);
      expect(parsePendingEngagement(raw)).toEqual({
        action,
        profileId,
        phaseId,
      });
    }
  });

  it('rejects a missing, malformed, or tampered value', () => {
    expect(parsePendingEngagement(null)).toBeNull();
    expect(parsePendingEngagement('')).toBeNull();
    expect(parsePendingEngagement('like:')).toBeNull();
    expect(parsePendingEngagement(`vote:${profileId}:${phaseId}`)).toBeNull();
    expect(parsePendingEngagement(`like:not-a-uuid:${phaseId}`)).toBeNull();
    expect(parsePendingEngagement(`like:${profileId}:`)).toBeNull();
    expect(
      parsePendingEngagement(`like:${profileId}:${phaseId}:extra`),
    ).toBeNull();
  });

  it('rejects a pending action that does not record its phase', () => {
    expect(parsePendingEngagement(`like:${profileId}`)).toBeNull();
  });
});

describe('withPendingEngagement', () => {
  it('appends a valid pending action to the destination', () => {
    const raw = serializePendingEngagement({
      action: 'follow',
      profileId,
      phaseId,
    });
    expect(withPendingEngagement('/en/decisions/x', raw)).toBe(
      `/en/decisions/x?${PENDING_ENGAGEMENT_PARAM}=follow%3A${profileId}%3A${phaseId}`,
    );
  });

  it('returns the bare destination when the value is absent or malformed', () => {
    expect(withPendingEngagement('/en/decisions/x', null)).toBe(
      '/en/decisions/x',
    );
    expect(withPendingEngagement('/en/decisions/x', 'like:nope')).toBe(
      '/en/decisions/x',
    );
  });
});

describe('pending engagement proof storage', () => {
  const makeStorage = () => {
    const entries = new Map<string, string>();
    return {
      getItem: (key: string) => entries.get(key) ?? null,
      setItem: (key: string, value: string) => {
        entries.set(key, value);
      },
      removeItem: (key: string) => {
        entries.delete(key);
      },
    };
  };

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const path = '/en/decisions/budget-2026';

  it('round-trips a saved proof and clears it', () => {
    vi.stubGlobal('sessionStorage', makeStorage());
    const raw = serializePendingEngagement({
      action: 'like',
      profileId,
      phaseId,
    });
    savePendingEngagementProof(raw, path);
    expect(hasPendingEngagementProof({ raw, path })).toBe(true);
    clearPendingEngagementProof();
    expect(hasPendingEngagementProof({ raw, path })).toBe(false);
  });

  it('refuses a proof saved for another value or another page', () => {
    vi.stubGlobal('sessionStorage', makeStorage());
    const raw = serializePendingEngagement({
      action: 'like',
      profileId,
      phaseId,
    });
    savePendingEngagementProof(raw, path);
    expect(
      hasPendingEngagementProof({ raw: `follow:${profileId}`, path }),
    ).toBe(false);
    expect(
      hasPendingEngagementProof({ raw, path: '/en/decisions/other' }),
    ).toBe(false);
  });

  it('expires an abandoned proof instead of keeping it for the tab lifetime', () => {
    vi.stubGlobal('sessionStorage', makeStorage());
    const raw = serializePendingEngagement({
      action: 'like',
      profileId,
      phaseId,
    });
    const savedAt = Date.now();
    vi.setSystemTime(savedAt);
    savePendingEngagementProof(raw, path);
    vi.setSystemTime(savedAt + 29 * 60 * 1000);
    expect(hasPendingEngagementProof({ raw, path })).toBe(true);
    vi.setSystemTime(savedAt + 31 * 60 * 1000);
    expect(hasPendingEngagementProof({ raw, path })).toBe(false);
    vi.useRealTimers();
  });

  it('refuses a legacy or tampered stored value', () => {
    const storage = makeStorage();
    vi.stubGlobal('sessionStorage', storage);
    const raw = serializePendingEngagement({
      action: 'like',
      profileId,
      phaseId,
    });
    storage.setItem('pendingEngagementProof', raw);
    expect(hasPendingEngagementProof({ raw, path })).toBe(false);
    storage.setItem('pendingEngagementProof', '{"raw":1,"path":2}');
    expect(hasPendingEngagementProof({ raw, path })).toBe(false);
  });

  it('degrades to no proof when storage is unavailable', () => {
    vi.stubGlobal('sessionStorage', undefined);
    expect(() => savePendingEngagementProof('like:x', path)).not.toThrow();
    expect(hasPendingEngagementProof({ raw: 'like:x', path })).toBe(false);
    expect(() => clearPendingEngagementProof()).not.toThrow();
  });

  it('degrades to no proof when storage throws', () => {
    vi.stubGlobal('sessionStorage', {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('denied');
      },
      removeItem: () => {
        throw new Error('denied');
      },
    });
    expect(() => savePendingEngagementProof('like:x', path)).not.toThrow();
    expect(hasPendingEngagementProof({ raw: 'like:x', path })).toBe(false);
    expect(() => clearPendingEngagementProof()).not.toThrow();
  });
});

describe('decideResumeStep', () => {
  const base = {
    raw: serializePendingEngagement({ action: 'like', profileId, phaseId }),
    pending: { action: 'like', profileId, phaseId } as const,
    hasProof: true,
    strayProof: false,
    isJoinEligible: false,
    canInteract: true,
    canEngage: true,
    stateUnknown: false,
    lookupFailed: false,
    isLiked: false,
    isFollowed: false,
  };

  it('does nothing without a pending action', () => {
    expect(decideResumeStep({ ...base, raw: null, pending: null })).toEqual({
      type: 'idle',
    });
  });

  it('disarms a stray proof when a member browses without a carried action', () => {
    expect(
      decideResumeStep({
        ...base,
        raw: null,
        pending: null,
        strayProof: true,
      }),
    ).toEqual({ type: 'clear' });
  });

  it('keeps the proof of a join-eligible visitor who is still mid-flow', () => {
    expect(
      decideResumeStep({
        ...base,
        raw: null,
        pending: null,
        strayProof: true,
        isJoinEligible: true,
      }),
    ).toEqual({ type: 'idle' });
  });

  it('clears a malformed pending action without announcing', () => {
    expect(decideResumeStep({ ...base, pending: null })).toEqual({
      type: 'clear',
    });
  });

  it('clears a crafted link that this browser never saved', () => {
    expect(decideResumeStep({ ...base, hasProof: false })).toEqual({
      type: 'clear',
    });
  });

  it('waits while the viewer is still join-eligible', () => {
    expect(decideResumeStep({ ...base, isJoinEligible: true })).toEqual({
      type: 'wait',
    });
  });

  it('waits, not fails, while a join-eligible viewer cannot engage yet', () => {
    expect(
      decideResumeStep({ ...base, isJoinEligible: true, canEngage: false }),
    ).toEqual({ type: 'wait' });
    expect(
      decideResumeStep({ ...base, isJoinEligible: true, canInteract: false }),
    ).toEqual({ type: 'wait' });
  });

  it('clears a crafted link even while the viewer is join-eligible', () => {
    expect(
      decideResumeStep({ ...base, hasProof: false, isJoinEligible: true }),
    ).toEqual({ type: 'clear' });
  });

  it('waits while the relationship state is unknown', () => {
    expect(decideResumeStep({ ...base, stateUnknown: true })).toEqual({
      type: 'wait',
    });
  });

  it('fails instead of waiting once the relationship lookup has failed', () => {
    expect(
      decideResumeStep({ ...base, stateUnknown: true, lookupFailed: true }),
    ).toEqual({ type: 'fail' });
  });

  it('fails when the member cannot engage on this decision', () => {
    expect(decideResumeStep({ ...base, canEngage: false })).toEqual({
      type: 'fail',
    });
    expect(decideResumeStep({ ...base, canInteract: false })).toEqual({
      type: 'fail',
    });
  });

  it('applies a like that is not yet counted', () => {
    expect(decideResumeStep(base)).toEqual({
      type: 'apply',
      shouldWrite: true,
    });
  });

  it('announces without writing when the like already counts', () => {
    expect(decideResumeStep({ ...base, isLiked: true })).toEqual({
      type: 'apply',
      shouldWrite: false,
    });
  });

  it('applies a follow against the follow flag, not the like flag', () => {
    const follow = {
      ...base,
      raw: serializePendingEngagement({ action: 'follow', profileId, phaseId }),
      pending: { action: 'follow', profileId, phaseId } as const,
      isLiked: true,
    };
    expect(decideResumeStep(follow)).toEqual({
      type: 'apply',
      shouldWrite: true,
    });
    expect(decideResumeStep({ ...follow, isFollowed: true })).toEqual({
      type: 'apply',
      shouldWrite: false,
    });
  });
});

describe('runResumeStep', () => {
  const run = (
    step: Parameters<typeof runResumeStep>[0]['step'],
    write: () => Promise<'applied' | 'superseded' | 'failed'>,
  ) => {
    const calls: string[] = [];
    return runResumeStep({
      step,
      write: () => {
        calls.push('write');
        return write();
      },
      onApplied: () => calls.push('applied'),
      onFailed: () => calls.push('failed'),
    }).then(() => calls);
  };

  it('reports a failure without writing', async () => {
    expect(await run({ type: 'fail' }, async () => 'applied')).toEqual([
      'failed',
    ]);
  });

  it('announces an action that already holds without writing it again', async () => {
    expect(
      await run({ type: 'apply', shouldWrite: false }, async () => 'applied'),
    ).toEqual(['applied']);
  });

  it('announces a write that lands', async () => {
    expect(
      await run({ type: 'apply', shouldWrite: true }, async () => 'applied'),
    ).toEqual(['write', 'applied']);
  });

  it('reports a write that fails or rejects', async () => {
    expect(
      await run({ type: 'apply', shouldWrite: true }, async () => 'failed'),
    ).toEqual(['write', 'failed']);
    expect(
      await run({ type: 'apply', shouldWrite: true }, () =>
        Promise.reject(new Error('down')),
      ),
    ).toEqual(['write', 'failed']);
  });

  it('stays quiet when a later press superseded the write', async () => {
    expect(
      await run({ type: 'apply', shouldWrite: true }, async () => 'superseded'),
    ).toEqual(['write']);
  });
});
