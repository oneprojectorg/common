import { and, db, eq, sql } from '@op/db/client';
import {
  type DecisionVoterEnrolment,
  decisionVoterEnrolments,
} from '@op/db/schema';
import { logger } from '@op/logging';
import type { User } from '@op/supabase/lib';
import { permission } from 'access-zones';

import { NotFoundError, ValidationError } from '../../utils';
import { assertInstanceProfileAccess, getIndividualProfileId } from '../access';
import { forwardGeocode } from './forwardGeocode';
import { getProcessCategories } from './getProcessCategories';
import { resolvePhases } from './instancePhases';
import {
  hasDecisionBoundaries,
  hasLinkedDecisionBoundaries,
  resolveBoundary,
} from './resolveBoundary';
import { getInstanceCurrentPhase } from './utils/instance';
import { getVoterEnrolment } from './utils/phaseSettings';

export type Geocode = (
  address: string,
) => Promise<ReadonlyArray<{ lat: number; lng: number }>>;

export type AddressResolution =
  | { status: 'resolved'; boundary: { id: string; name: string } | null }
  | { status: 'not_found' }
  | { status: 'lookup_failed' }
  | { status: 'outside' };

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

  const phase = getInstanceCurrentPhase(await resolvePhases({ instance }));
  const rule = phase ? getVoterEnrolment(phase) : undefined;

  if (!rule) {
    throw new ValidationError('This decision has no enrolment step');
  }

  return { profileId, instance, rule };
};

const findRow = (processInstanceId: string, profileId: string) =>
  db.query.decisionVoterEnrolments.findFirst({
    where: { processInstanceId, profileId },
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
  return (await findRow(processInstanceId, profileId)) ?? null;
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
  await db
    .insert(decisionVoterEnrolments)
    .values({ processInstanceId, profileId })
    .onConflictDoUpdate({
      target: [
        decisionVoterEnrolments.processInstanceId,
        decisionVoterEnrolments.profileId,
      ],
      set: { updatedAt: sql`(now() AT TIME ZONE 'utc'::text)` },
    });
  const row = await findRow(processInstanceId, profileId);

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
  const { profileId, instance, rule } = await loadEnrolmentContext({
    processInstanceId,
    authUserId,
  });
  const row = await findRow(processInstanceId, profileId);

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

export type VoterEnrolmentStep = 'awaiting_address' | 'awaiting_agree';

export async function pendingEnrolmentStep({
  processInstanceId,
  taxonomyTermId,
  rule,
}: {
  processInstanceId: string;
  taxonomyTermId: string | null;
  rule: { boundary: boolean };
}): Promise<VoterEnrolmentStep> {
  if (!rule.boundary || taxonomyTermId) {
    return 'awaiting_agree';
  }
  const instance = await db.query.processInstances.findFirst({
    where: { id: processInstanceId },
    columns: { profileId: true },
  });
  const linkedConfigured = instance?.profileId
    ? await hasLinkedDecisionBoundaries({ profileId: instance.profileId })
    : false;
  return linkedConfigured ? 'awaiting_address' : 'awaiting_agree';
}

/**
 * The voter picks their category from the process's categories, where the
 * phase rule allows it. Sets the enrolment's term the way `resolveVoterAddress`
 * does from an address; the attestation still follows.
 */
export async function chooseVoterCategory({
  processInstanceId,
  user,
  taxonomyTermId,
}: {
  processInstanceId: string;
  user: User;
  taxonomyTermId: string;
}): Promise<DecisionVoterEnrolment> {
  const { profileId, rule } = await loadEnrolmentContext({
    processInstanceId,
    authUserId: user.id,
  });

  if (!rule.chooseCategory) {
    throw new ValidationError(
      'This decision does not let voters choose their category',
    );
  }

  const categories = await getProcessCategories({ processInstanceId, user });

  if (!categories.some((category) => category.id === taxonomyTermId)) {
    throw new ValidationError('That category is not part of this decision');
  }

  await db
    .insert(decisionVoterEnrolments)
    .values({ processInstanceId, profileId, taxonomyTermId })
    .onConflictDoUpdate({
      target: [
        decisionVoterEnrolments.processInstanceId,
        decisionVoterEnrolments.profileId,
      ],
      set: { taxonomyTermId },
    });
  const row = await findRow(processInstanceId, profileId);

  if (!row) {
    throw new NotFoundError('Voter enrolment', processInstanceId);
  }

  return row;
}

/** Where the web enrolment dialog opens. */
export type VoterEnrolmentWebStep =
  | 'awaiting_category'
  | 'awaiting_attestation'
  | 'enrolled';

export interface VoterEnrolmentState {
  /** Null when the current phase has no enrolment step. */
  rule: {
    attestation: string;
    boundary: boolean;
    chooseCategory: boolean;
  } | null;
  /** Null when the caller has no session, no individual profile, or has not started. */
  enrolment: {
    step: VoterEnrolmentWebStep;
    taxonomyTermId: string | null;
    termLabel: string | null;
    enrolledAt: Date | null;
  } | null;
}

/**
 * The enrolment rule of the current phase and the caller's progress through
 * it, for the voting page. Readable by anyone who can read the decision; a
 * caller with no session gets the rule alone.
 */
export async function getVoterEnrolmentState({
  processInstanceId,
  user,
}: {
  processInstanceId: string;
  user: User | undefined;
}): Promise<VoterEnrolmentState> {
  const instance = await db.query.processInstances.findFirst({
    where: { id: processInstanceId },
    columns: {
      id: true,
      profileId: true,
      ownerProfileId: true,
      instanceData: true,
      currentStateId: true,
    },
  });

  if (!instance) {
    throw new NotFoundError('Process instance', processInstanceId);
  }

  await assertInstanceProfileAccess({
    user,
    instance,
    profilePermissions: { decisions: permission.READ },
    orgFallbackPermissions: [{ decisions: permission.READ }],
  });

  const phase = getInstanceCurrentPhase(await resolvePhases({ instance }));
  const rule = (phase && getVoterEnrolment(phase)) ?? null;

  if (!rule || !user) {
    return { rule, enrolment: null };
  }

  let profileId: string;
  try {
    profileId = await getIndividualProfileId(user.id);
  } catch {
    // Anonymous and other sessions without an individual profile have no row.
    return { rule, enrolment: null };
  }

  const row = await db.query.decisionVoterEnrolments.findFirst({
    where: { processInstanceId, profileId },
    with: { taxonomyTerm: { columns: { label: true } } },
  });

  if (!row) {
    return { rule, enrolment: null };
  }

  let step: VoterEnrolmentWebStep;
  if (isVoterEnrolled(row)) {
    step = 'enrolled';
  } else if (row.taxonomyTermId || !(rule.boundary || rule.chooseCategory)) {
    step = 'awaiting_attestation';
  } else if (rule.chooseCategory) {
    step = 'awaiting_category';
  } else {
    const pending = await pendingEnrolmentStep({
      processInstanceId,
      taxonomyTermId: row.taxonomyTermId,
      rule,
    });
    step =
      pending === 'awaiting_address'
        ? 'awaiting_category'
        : 'awaiting_attestation';
  }

  return {
    rule,
    enrolment: {
      step,
      taxonomyTermId: row.taxonomyTermId,
      termLabel: row.taxonomyTerm?.label ?? null,
      enrolledAt: row.enrolledAt,
    },
  };
}
