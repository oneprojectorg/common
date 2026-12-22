import { and, db, eq, sql } from '@op/db/client';
import {
  type DecisionVoterEnrolment,
  decisionVoterEnrolments,
} from '@op/db/schema';
import { logger } from '@op/logging';
import type { User } from '@op/supabase/lib';
import { type AccessZonePermissionInput, permission } from 'access-zones';

import { NotFoundError, UnauthorizedError, ValidationError } from '../../utils';
import {
  type AccessUser,
  assertInstanceProfileAccess,
  getIndividualProfileId,
} from '../access';
import { forwardGeocode } from './forwardGeocode';
import { getProcessCategories } from './getProcessCategories';
import { resolvePhases } from './instancePhases';
import {
  hasDecisionBoundaries,
  hasLinkedDecisionBoundaries,
  resolveBoundary,
} from './resolveBoundary';
import type { VoterEnrolmentRule } from './schemas/types';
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

// Who may enrol, and read their enrolment: anyone who can read the decision,
// directly, through the owning organization, or through its Public role. The
// vote permission is asserted where the ballot is cast (`submitVote`).
const ENROLMENT_READ: AccessZonePermissionInput = [
  { decisions: permission.ADMIN },
  { decisions: permission.READ },
];

const assertCanReadDecision = ({
  user,
  instance,
}: {
  user: AccessUser | undefined;
  instance: { profileId: string | null; ownerProfileId: string | null };
}) =>
  assertInstanceProfileAccess({
    user,
    instance,
    profilePermissions: ENROLMENT_READ,
    orgFallbackPermissions: ENROLMENT_READ,
  });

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
        ownerProfileId: true,
        instanceData: true,
        currentStateId: true,
      },
    }),
  ]);

  if (!instance) {
    throw new NotFoundError('Process instance', processInstanceId);
  }

  await assertCanReadDecision({ user: { id: authUserId }, instance });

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

  if (isVoterEnrolled(await findRow(processInstanceId, profileId))) {
    throw new ValidationError('You are already enrolled in this decision');
  }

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

  if (
    !row.taxonomyTermId &&
    (await isCategoryRequired({ instance, rule, user: { id: authUserId } }))
  ) {
    throw new ValidationError('Give an address or a category before affirming');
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
 * Whether the voter can pick a category from the process's categories: the
 * rule allows it and the process has at least one.
 */
const canChooseCategory = async ({
  processInstanceId,
  rule,
  user,
}: {
  processInstanceId: string;
  rule: Required<VoterEnrolmentRule>;
  user: AccessUser;
}): Promise<boolean> =>
  rule.chooseCategory &&
  (await getProcessCategories({ processInstanceId, user })).length > 0;

/**
 * Whether the voter must hold a category before they affirm. `boundary` is the
 * switch that makes a category required; it binds only when the voter has a
 * way to get one, from a boundary that links a category or from the process's
 * categories. Otherwise they enrol with no category, as before.
 */
async function isCategoryRequired({
  instance,
  rule,
  user,
}: {
  instance: { id: string; profileId: string | null };
  rule: Required<VoterEnrolmentRule>;
  user: AccessUser;
}): Promise<boolean> {
  if (!rule.boundary) {
    return false;
  }
  const linkedConfigured = instance.profileId
    ? await hasLinkedDecisionBoundaries({ profileId: instance.profileId })
    : false;
  return (
    linkedConfigured ||
    canChooseCategory({ processInstanceId: instance.id, rule, user })
  );
}

/**
 * The voter picks their category from the process's categories, where the
 * phase rule allows it. Sets the enrolment's term the way `resolveVoterAddress`
 * does from an address; the attestation still follows. Refused once the voter
 * has affirmed, since the attestation covered the category they held then.
 */
export async function chooseVoterCategory({
  processInstanceId,
  authUserId,
  taxonomyTermId,
}: EnrolmentKey & { taxonomyTermId: string }): Promise<DecisionVoterEnrolment> {
  const { profileId, rule } = await loadEnrolmentContext({
    processInstanceId,
    authUserId,
  });

  if (!rule.chooseCategory) {
    throw new ValidationError(
      'This decision does not let voters choose their category',
    );
  }

  const categories = await getProcessCategories({
    processInstanceId,
    user: { id: authUserId },
  });

  if (!categories.some((category) => category.id === taxonomyTermId)) {
    throw new ValidationError('That category is not part of this decision');
  }

  const existing = await findRow(processInstanceId, profileId);

  if (isVoterEnrolled(existing)) {
    throw new ValidationError('You are already enrolled in this decision');
  }

  await db
    .insert(decisionVoterEnrolments)
    .values({ processInstanceId, profileId, taxonomyTermId })
    .onConflictDoUpdate({
      target: [
        decisionVoterEnrolments.processInstanceId,
        decisionVoterEnrolments.profileId,
      ],
      set: {
        taxonomyTermId,
        updatedAt: sql`(now() AT TIME ZONE 'utc'::text)`,
      },
      // A concurrent affirmation between the read above and this write keeps
      // its category.
      setWhere: sql`${decisionVoterEnrolments.enrolledAt} IS NULL`,
    });
  const row = await findRow(processInstanceId, profileId);

  if (!row) {
    throw new NotFoundError('Voter enrolment', processInstanceId);
  }

  if (row.taxonomyTermId !== taxonomyTermId) {
    throw new ValidationError('You are already enrolled in this decision');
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
  rule: Required<VoterEnrolmentRule> | null;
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
 * caller with no session gets the rule alone. Only ever the caller's own row.
 *
 * Without a category the dialog opens on the category step when the voter
 * must hold one (see {@link isCategoryRequired}) or may pick one; otherwise on
 * the attestation, as `pendingEnrolmentStep` does for SMS.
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

  await assertCanReadDecision({ user, instance });

  const phase = getInstanceCurrentPhase(await resolvePhases({ instance }));
  const rule = (phase && getVoterEnrolment(phase)) ?? null;

  if (!rule || !user) {
    return { rule, enrolment: null };
  }

  let profileId: string;
  try {
    profileId = await getIndividualProfileId(user.id);
  } catch (error) {
    // A session without an individual profile has no row.
    if (error instanceof UnauthorizedError) {
      return { rule, enrolment: null };
    }
    throw error;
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
  } else if (row.taxonomyTermId) {
    step = 'awaiting_attestation';
  } else {
    const [required, choosable] = await Promise.all([
      isCategoryRequired({ instance, rule, user }),
      canChooseCategory({ processInstanceId, rule, user }),
    ]);
    step = required || choosable ? 'awaiting_category' : 'awaiting_attestation';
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
