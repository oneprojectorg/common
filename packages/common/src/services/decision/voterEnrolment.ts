import { and, db, eq, sql } from '@op/db/client';
import {
  type DecisionVoterEnrolment,
  decisionVoterEnrolments,
} from '@op/db/schema';
import { logger } from '@op/logging';
import { permission } from 'access-zones';

import { NotFoundError, ValidationError } from '../../utils';
import { getIndividualProfileId } from '../access';
import { assertProfileAccess } from '../assert';
import { forwardGeocode } from './forwardGeocode';
import { resolvePhases } from './instancePhases';
import { decisionPermission } from './permissions';
import {
  hasDecisionBoundaries,
  hasLinkedDecisionBoundaries,
  resolveBoundary,
} from './resolveBoundary';
import type {
  VoterAddressResolutionStatus,
  VoterEnrolmentStep,
} from './schemas/types';
import { getInstanceCurrentPhase } from './utils/instance';
import { getVoterEnrolment } from './utils/phaseSettings';

export type Geocode = (
  address: string,
) => Promise<ReadonlyArray<{ lat: number; lng: number }>>;

export type AddressResolution =
  | { status: 'resolved'; boundary: { id: string; name: string } | null }
  | { status: Exclude<VoterAddressResolutionStatus, 'resolved'> };

interface EnrolmentKey {
  processInstanceId: string;
  authUserId: string;
}

const defaultGeocode: Geocode = (address) => forwardGeocode({ query: address });

const loadEnrolmentContext = async ({
  processInstanceId,
  authUserId,
}: EnrolmentKey) => {
  const [profileId, instance] = await Promise.all([
    getIndividualProfileId(authUserId),
    db.query.processInstances.findFirst({
      where: { id: processInstanceId },
      columns: {
        id: true,
        profileId: true,
        instanceData: true,
        currentStateId: true,
      },
    }),
  ]);

  if (!instance) {
    throw new NotFoundError('Process instance', processInstanceId);
  }

  if (!instance.profileId) {
    throw new NotFoundError('Decision profile', processInstanceId);
  }

  // The same grant submitVote checks: enrolment is the doorway to the vote.
  await assertProfileAccess({
    user: { id: authUserId },
    profileId: instance.profileId,
    permissions: [
      { decisions: permission.ADMIN },
      { decisions: decisionPermission.VOTE },
    ],
  });

  const phase = getInstanceCurrentPhase(await resolvePhases({ instance }));
  const rule = phase ? getVoterEnrolment(phase) : undefined;

  if (!rule) {
    throw new ValidationError('This decision has no enrolment step');
  }

  return { profileId, instance, rule };
};

export const findVoterEnrolmentByProfile = ({
  processInstanceId,
  profileId,
}: {
  processInstanceId: string;
  profileId: string;
}): Promise<DecisionVoterEnrolment | undefined> =>
  db.query.decisionVoterEnrolments.findFirst({
    where: { processInstanceId, profileId },
  });

const upsertVoterEnrolmentRow = ({
  processInstanceId,
  profileId,
}: {
  processInstanceId: string;
  profileId: string;
}) =>
  db
    .insert(decisionVoterEnrolments)
    .values({ processInstanceId, profileId })
    .onConflictDoUpdate({
      target: [
        decisionVoterEnrolments.processInstanceId,
        decisionVoterEnrolments.profileId,
      ],
      set: { updatedAt: sql`(now() AT TIME ZONE 'utc'::text)` },
    });

const rowFilter = (processInstanceId: string, profileId: string) =>
  and(
    eq(decisionVoterEnrolments.processInstanceId, processInstanceId),
    eq(decisionVoterEnrolments.profileId, profileId),
  );

export const isVoterEnrolled = (
  row: { enrolledAt: Date | string | null } | null | undefined,
): boolean => row?.enrolledAt != null;

export async function findVoterEnrolment({
  processInstanceId,
  authUserId,
}: EnrolmentKey): Promise<DecisionVoterEnrolment | null> {
  const profileId = await getIndividualProfileId(authUserId);
  return (
    (await findVoterEnrolmentByProfile({ processInstanceId, profileId })) ??
    null
  );
}

export async function findVoterEnrolmentWithTerm({
  processInstanceId,
  authUserId,
}: EnrolmentKey): Promise<
  (DecisionVoterEnrolment & { taxonomyTerm: { label: string } | null }) | null
> {
  const profileId = await getIndividualProfileId(authUserId);
  const row = await db.query.decisionVoterEnrolments.findFirst({
    where: { processInstanceId, profileId },
    with: { taxonomyTerm: { columns: { label: true } } },
  });
  return row ?? null;
}

export async function startVoterEnrolment({
  processInstanceId,
  authUserId,
}: EnrolmentKey): Promise<DecisionVoterEnrolment> {
  const { profileId } = await loadEnrolmentContext({
    processInstanceId,
    authUserId,
  });
  await upsertVoterEnrolmentRow({ processInstanceId, profileId });
  const row = await findVoterEnrolmentByProfile({
    processInstanceId,
    profileId,
  });

  if (!row) {
    throw new NotFoundError('Voter enrolment', processInstanceId);
  }

  return row;
}

export async function resolveVoterAddress({
  processInstanceId,
  authUserId,
  address,
  geocode = defaultGeocode,
}: EnrolmentKey & {
  address: string;
  geocode?: Geocode;
}): Promise<AddressResolution> {
  const { profileId, instance, rule } = await loadEnrolmentContext({
    processInstanceId,
    authUserId,
  });
  await db
    .insert(decisionVoterEnrolments)
    .values({ processInstanceId, profileId })
    .onConflictDoNothing();

  let point: Awaited<ReturnType<Geocode>>[number] | undefined;
  try {
    [point] = await geocode(address);
  } catch (error) {
    logger.error('Address lookup failed', { error });
    return { status: 'lookup_failed' };
  }

  if (!point) {
    return { status: 'not_found' };
  }

  const [boundariesConfigured, linkedConfigured] = instance.profileId
    ? await Promise.all([
        hasDecisionBoundaries({ profileId: instance.profileId }),
        hasLinkedDecisionBoundaries({ profileId: instance.profileId }),
      ])
    : [false, false];
  const boundary =
    boundariesConfigured && instance.profileId
      ? await resolveBoundary({
          lat: point.lat,
          lng: point.lng,
          profileId: instance.profileId,
        })
      : null;

  if (rule.boundary && linkedConfigured && !boundary?.taxonomyTermId) {
    return { status: 'outside' };
  }

  await db
    .update(decisionVoterEnrolments)
    .set({ taxonomyTermId: boundary?.taxonomyTermId ?? null })
    .where(rowFilter(processInstanceId, profileId));

  return {
    status: 'resolved',
    boundary: boundary ? { id: boundary.id, name: boundary.name } : null,
  };
}

export async function affirmVoterAttestation({
  processInstanceId,
  authUserId,
}: EnrolmentKey): Promise<DecisionVoterEnrolment> {
  const context = await loadEnrolmentContext({ processInstanceId, authUserId });
  return affirmEnrolment({ processInstanceId, ...context });
}

async function affirmEnrolment({
  processInstanceId,
  profileId,
  instance,
  rule,
}: { processInstanceId: string } & Awaited<
  ReturnType<typeof loadEnrolmentContext>
>): Promise<DecisionVoterEnrolment> {
  const row = await findVoterEnrolmentByProfile({
    processInstanceId,
    profileId,
  });

  if (!row) {
    throw new ValidationError('Start enrolment before affirming');
  }

  if (isVoterEnrolled(row)) {
    return row;
  }

  if (rule.boundary && !row.taxonomyTermId) {
    const linkedConfigured = instance.profileId
      ? await hasLinkedDecisionBoundaries({ profileId: instance.profileId })
      : false;
    if (linkedConfigured) {
      throw new ValidationError('Give an address before affirming');
    }
  }

  const [enrolled] = await db
    .update(decisionVoterEnrolments)
    .set({ enrolledAt: new Date() })
    .where(rowFilter(processInstanceId, profileId))
    .returning();

  if (!enrolled) {
    throw new NotFoundError('Voter enrolment', processInstanceId);
  }

  return enrolled;
}

// Starts and affirms the enrolment in one step, loading the context once.
export async function enrolVoter({
  processInstanceId,
  authUserId,
}: EnrolmentKey): Promise<DecisionVoterEnrolment> {
  const context = await loadEnrolmentContext({ processInstanceId, authUserId });
  await upsertVoterEnrolmentRow({
    processInstanceId,
    profileId: context.profileId,
  });
  return affirmEnrolment({ processInstanceId, ...context });
}

export interface PendingVoterEnrolment {
  processInstanceId: string;
  taxonomyTermId: string | null;
  termLabel: string | null;
}

export async function findPendingVoterEnrolment({
  authUserId,
  processInstanceId,
  preferInstanceId,
}: {
  authUserId: string;
  /** Only this decision's pending row. */
  processInstanceId?: string;
  /** This decision's pending row when it has one, else the latest anywhere. */
  preferInstanceId?: string;
}): Promise<PendingVoterEnrolment | null> {
  const profileId = await getIndividualProfileId(authUserId);
  const rows = await db.query.decisionVoterEnrolments.findMany({
    where: {
      profileId,
      enrolledAt: { isNull: true },
      ...(processInstanceId ? { processInstanceId } : {}),
    },
    columns: { processInstanceId: true, taxonomyTermId: true, updatedAt: true },
    with: { taxonomyTerm: { columns: { label: true } } },
    orderBy: { updatedAt: 'desc' },
  });
  const row =
    rows.find(
      (candidate) => candidate.processInstanceId === preferInstanceId,
    ) ?? rows[0];

  return row
    ? {
        processInstanceId: row.processInstanceId,
        taxonomyTermId: row.taxonomyTermId,
        termLabel: row.taxonomyTerm?.label ?? null,
      }
    : null;
}

export async function pendingEnrolmentStep({
  processInstanceId,
  taxonomyTermId,
  rule,
  ownerProfileId,
}: {
  processInstanceId: string;
  taxonomyTermId: string | null;
  rule: { boundary: boolean };
  /** The instance's owner profile id when the caller already holds it. Omit to look it up. */
  ownerProfileId?: string;
}): Promise<VoterEnrolmentStep> {
  if (!rule.boundary || taxonomyTermId) {
    return 'awaiting_agree';
  }
  const profileId =
    ownerProfileId ??
    (
      await db.query.processInstances.findFirst({
        where: { id: processInstanceId },
        columns: { profileId: true },
      })
    )?.profileId ??
    null;
  const linkedConfigured = profileId
    ? await hasLinkedDecisionBoundaries({ profileId })
    : false;
  return linkedConfigured ? 'awaiting_address' : 'awaiting_agree';
}
