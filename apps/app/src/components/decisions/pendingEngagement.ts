import { z } from 'zod';

export const PENDING_ENGAGEMENT_PARAM = 'resume';

const PENDING_ENGAGEMENT_STORAGE_KEY = 'pendingEngagementProof';

// Long enough for email, OTP and the promote onboarding; short enough that a
// press abandoned mid-claim cannot be replayed by a crafted link hours later.
const PENDING_ENGAGEMENT_PROOF_TTL_MS = 30 * 60 * 1000;

const storedProofSchema = z.object({
  raw: z.string(),
  path: z.string(),
  savedAt: z.number(),
});

export const savePendingEngagementProof = (raw: string, path: string): void => {
  try {
    globalThis.sessionStorage.setItem(
      PENDING_ENGAGEMENT_STORAGE_KEY,
      JSON.stringify({ raw, path, savedAt: Date.now() }),
    );
  } catch {
    return;
  }
};

/**
 * Whether this browser pressed `raw` on `path` recently. The URL param alone
 * is not proof of intent — anyone can craft it — so replay also demands the
 * matching sessionStorage record: same value, same page, not expired.
 */
export const hasPendingEngagementProof = ({
  raw,
  path,
}: {
  raw: string;
  path: string;
}): boolean => {
  let stored: string | null = null;
  try {
    stored = globalThis.sessionStorage.getItem(PENDING_ENGAGEMENT_STORAGE_KEY);
  } catch {
    return false;
  }
  if (!stored) {
    return false;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(stored);
  } catch {
    return false;
  }
  const proof = storedProofSchema.safeParse(parsed);
  return (
    proof.success &&
    proof.data.raw === raw &&
    proof.data.path === path &&
    Date.now() - proof.data.savedAt <= PENDING_ENGAGEMENT_PROOF_TTL_MS
  );
};

export const hasStoredPendingEngagementProof = (): boolean => {
  try {
    return (
      globalThis.sessionStorage.getItem(PENDING_ENGAGEMENT_STORAGE_KEY) !== null
    );
  } catch {
    return false;
  }
};

export const clearPendingEngagementProof = (): void => {
  try {
    globalThis.sessionStorage.removeItem(PENDING_ENGAGEMENT_STORAGE_KEY);
  } catch {
    return;
  }
};

export type EngagementAction = 'like' | 'follow';

export interface PendingEngagement {
  action: EngagementAction;
  profileId: string;
}

export type JoinTrigger = 'generic' | 'like' | 'follow';

const pendingEngagementSchema = z.object({
  action: z.enum(['like', 'follow']),
  profileId: z.uuid(),
});

export const parseJoinParam = (value: string | null): JoinTrigger | null => {
  if (!value) {
    return null;
  }
  if (value === 'like' || value === 'follow') {
    return value;
  }
  return 'generic';
};

export const joinPromptKeys = (trigger: JoinTrigger) =>
  trigger === 'follow'
    ? ({
        title: 'decisions.joinPromptFollowTitle',
        description: 'decisions.joinPromptFollowDescription',
      } as const)
    : ({
        title: 'decisions.joinPromptTitle',
        description: 'decisions.joinPromptDescription',
      } as const);

export const serializePendingEngagement = (
  pending: PendingEngagement,
): string => `${pending.action}:${pending.profileId}`;

export const parsePendingEngagement = (
  value: string | null,
): PendingEngagement | null => {
  if (!value) {
    return null;
  }
  const parts = value.split(':');
  if (parts.length !== 2) {
    return null;
  }
  const [action, profileId] = parts;
  const result = pendingEngagementSchema.safeParse({ action, profileId });
  return result.success ? result.data : null;
};

export const withPendingEngagement = (
  pathname: string,
  raw: string | null,
): string => {
  const pending = parsePendingEngagement(raw);
  if (!pending) {
    return pathname;
  }
  const params = new URLSearchParams({
    [PENDING_ENGAGEMENT_PARAM]: serializePendingEngagement(pending),
  });
  return `${pathname}?${params.toString()}`;
};

export type ResumeStep =
  | { type: 'idle' }
  | { type: 'clear' }
  | { type: 'wait' }
  | { type: 'fail' }
  | { type: 'apply'; shouldWrite: boolean };

export const decideResumeStep = ({
  raw,
  pending,
  hasProof,
  strayProof,
  isJoinEligible,
  canInteract,
  canEngage,
  stateUnknown,
  lookupFailed,
  isLiked,
  isFollowed,
}: {
  raw: string | null;
  pending: PendingEngagement | null;
  hasProof: boolean;
  /** A proof sits in storage although the URL carries no action. */
  strayProof: boolean;
  isJoinEligible: boolean;
  canInteract: boolean;
  canEngage: boolean;
  stateUnknown: boolean;
  lookupFailed: boolean;
  isLiked: boolean;
  isFollowed: boolean;
}): ResumeStep => {
  if (!raw) {
    // A member browsing with no carried action has no use for a stored
    // proof; clearing it here disarms an abandoned press. A join-eligible
    // visitor keeps theirs — their claim round trip may still be running.
    return strayProof && !isJoinEligible ? { type: 'clear' } : { type: 'idle' };
  }
  if (!pending) {
    return { type: 'clear' };
  }
  if (!hasProof) {
    return { type: 'clear' };
  }
  if (isJoinEligible) {
    return { type: 'wait' };
  }
  if (!canInteract || !canEngage) {
    return { type: 'fail' };
  }
  if (lookupFailed) {
    return { type: 'fail' };
  }
  if (stateUnknown) {
    return { type: 'wait' };
  }
  const already = pending.action === 'like' ? isLiked : isFollowed;
  return { type: 'apply', shouldWrite: !already };
};
