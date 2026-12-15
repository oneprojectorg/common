import { z } from 'zod';

import {
  DECISION_JOINED,
  PROFILE_FOLLOWED,
  PROPOSAL_FOLLOWED,
  PROPOSAL_SUBMITTED,
  REACTION_ADDED,
  decisionJoinSnapshotSchema,
  getDecisionPath,
  getPostLinkPath,
  getProposalPath,
  postReactionSnapshotSchema,
  profileFollowSnapshotSchema,
  proposalFollowSnapshotSchema,
  proposalSubmissionSnapshotSchema,
} from './views';

// Client-safe, like ./views. A snapshot holds what the recipient of a
// notification reads, so the actor's own view of it reads other fields.

export const OWN_ACTIVITY_VERBS = [
  PROPOSAL_FOLLOWED,
  PROFILE_FOLLOWED,
  REACTION_ADDED,
  PROPOSAL_SUBMITTED,
  DECISION_JOINED,
] as const;

export type OwnActivityVerb = (typeof OWN_ACTIVITY_VERBS)[number];

export interface OwnActivityTargetProfile {
  name: string;
  slug: string;
  type: string;
}

export interface OwnActivityRead {
  verb: OwnActivityVerb;
  title: string;
  context: string | null;
  href: string | null;
}

type Reader = (
  snapshot: unknown,
  targetProfile: OwnActivityTargetProfile | null,
) => Omit<OwnActivityRead, 'verb'> | null;

const parse = <TSnapshot>(
  schema: z.ZodType<TSnapshot>,
  read: (
    snapshot: TSnapshot,
    targetProfile: OwnActivityTargetProfile | null,
  ) => Omit<OwnActivityRead, 'verb'> | null,
): Reader => {
  return (raw, targetProfile) => {
    const parsed = schema.safeParse(raw);
    return parsed.success ? read(parsed.data, targetProfile) : null;
  };
};

const readers: Record<OwnActivityVerb, Reader> = {
  [PROPOSAL_FOLLOWED]: parse(proposalFollowSnapshotSchema, (snapshot) => ({
    title: snapshot.proposalTitle,
    context: null,
    href: getProposalPath(snapshot),
  })),
  // The snapshot names only the follower and, for an org, the followed org.
  [PROFILE_FOLLOWED]: parse(profileFollowSnapshotSchema, (_, targetProfile) =>
    targetProfile
      ? {
          title: targetProfile.name,
          context: null,
          href: `/${targetProfile.type === 'org' ? 'org' : 'profile'}/${targetProfile.slug}`,
        }
      : null,
  ),
  [REACTION_ADDED]: parse(postReactionSnapshotSchema, (snapshot) => ({
    title: snapshot.postExcerpt,
    context: null,
    href: getPostLinkPath(snapshot),
  })),
  [PROPOSAL_SUBMITTED]: parse(
    proposalSubmissionSnapshotSchema,
    ({ proposalTitle, processName, decisionSlug, proposalProfileId }) => ({
      title: proposalTitle,
      context: processName,
      href: decisionSlug
        ? getProposalPath({ decisionSlug, proposalProfileId })
        : null,
    }),
  ),
  [DECISION_JOINED]: parse(decisionJoinSnapshotSchema, (snapshot) => ({
    title: snapshot.processName,
    context: null,
    href: getDecisionPath(snapshot),
  })),
};

const isOwnActivityVerb = (verb: string): verb is OwnActivityVerb =>
  OWN_ACTIVITY_VERBS.some((ownVerb) => ownVerb === verb);

export const readOwnActivity = ({
  verb,
  snapshot,
  targetProfile,
}: {
  verb: string;
  snapshot: unknown;
  targetProfile: OwnActivityTargetProfile | null;
}): OwnActivityRead | null => {
  if (!isOwnActivityVerb(verb)) {
    return null;
  }
  const read = readers[verb](snapshot, targetProfile);
  return read ? { verb, ...read } : null;
};
