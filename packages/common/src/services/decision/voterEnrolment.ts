import { and, db, eq, sql } from '@op/db/client';
import {
  type DecisionVoterEnrolment,
  decisionVoterEnrolments,
} from '@op/db/schema';
import { logger } from '@op/logging';
import type { User } from '@op/supabase/lib';
import { type AccessZonePermissionInput, permission } from 'access-zones';
import type { SQL } from 'drizzle-orm';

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

type EnrolmentRule = Required<VoterEnrolmentRule>;

/**
 * Where the voter enrols from. The web offers a choice of category where the
 * rule allows one; SMS places a ballot by address alone, so a category binds
 * an SMS voter only when a boundary can resolve one.
 */
export type EnrolmentChannel = 'web' | 'sms';

interface EnrolmentInstance {
  id: string;
  profileId: string | null;
}

// Uncached: the address is never stored, not even as a lookup's key.
const defaultGeocode: Geocode = (address) =>
  forwardGeocode({ query: address, cached: false });

const nowUtc = () => sql`(now() AT TIME ZONE 'utc'::text)`;

// Who may enrol, and read their enrolment: anyone who can read the decision,
// directly, through the owning organization, or through its Public role. The
// vote permission is asserted where the ballot is cast (`submitVote`).
const ENROLMENT_READ: AccessZonePermissionInput = [
  { decisions: permission.ADMIN },
  { decisions: permission.READ },
];

/**
 * The decision and its current phase's enrolment rule, for a caller who may
 * read it. `rule` is null when the phase has no enrolment step.
 */
const loadInstanceRule = async ({
  processInstanceId,
  user,
}: {
  processInstanceId: string;
  user: AccessUser | undefined;
}) => {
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
    profilePermissions: ENROLMENT_READ,
    orgFallbackPermissions: ENROLMENT_READ,
  });

  const phase = getInstanceCurrentPhase(await resolvePhases({ instance }));
  const rule: EnrolmentRule | null =
    (phase && getVoterEnrolment(phase)) ?? null;

  return { instance, rule };
};

/** The same, for a write: the caller's profile, and a rule there must be. */
const loadEnrolmentContext = async ({
  processInstanceId,
  authUserId,
}: EnrolmentKey) => {
  const [profileId, { instance, rule }] = await Promise.all([
    getIndividualProfileId(authUserId),
    loadInstanceRule({ processInstanceId, user: { id: authUserId } }),
  ]);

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

/**
 * Creates the voter's row, or updates it where it exists. Undefined when
 * `setWhere` kept the update from applying.
 */
const upsertEnrolment = async ({
  processInstanceId,
  profileId,
  set = {},
  setWhere,
}: {
  processInstanceId: string;
  profileId: string;
  set?: Partial<Pick<DecisionVoterEnrolment, 'taxonomyTermId' | 'enrolledAt'>>;
  setWhere?: SQL;
}): Promise<DecisionVoterEnrolment | undefined> => {
  const [row] = await db
    .insert(decisionVoterEnrolments)
    .values({ processInstanceId, profileId, ...set })
    .onConflictDoUpdate({
      target: [
        decisionVoterEnrolments.processInstanceId,
        decisionVoterEnrolments.profileId,
      ],
      set: { ...set, updatedAt: nowUtc() },
      setWhere,
    })
    .returning();

  return row;
};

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

/** Opens the voter's row. SMS starts here; the web starts with its first write. */
export async function startVoterEnrolment({
  processInstanceId,
  authUserId,
}: EnrolmentKey): Promise<DecisionVoterEnrolment> {
  const { profileId } = await loadEnrolmentContext({
    processInstanceId,
    authUserId,
  });
  const row = await upsertEnrolment({ processInstanceId, profileId });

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

  if (
    isVoterEnrolled(await upsertEnrolment({ processInstanceId, profileId }))
  ) {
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

  // Checked again at the write: an affirmation that landed while the address
  // was being looked up fixed the category the voter held then.
  const [updated] = await db
    .update(decisionVoterEnrolments)
    .set({ taxonomyTermId: boundary?.taxonomyTermId ?? null })
    .where(
      and(
        rowFilter(processInstanceId, profileId),
        sql`${decisionVoterEnrolments.enrolledAt} IS NULL`,
      ),
    )
    .returning({ id: decisionVoterEnrolments.id });

  if (!updated) {
    throw new ValidationError('You are already enrolled in this decision');
  }

  return {
    status: 'resolved',
    boundary: boundary ? { id: boundary.id, name: boundary.name } : null,
  };
}

/**
 * Stamps the affirmation. Opens the row where the voter has none, so a web
 * voter who needs no category enrols in one write. Idempotent once enrolled.
 */
export async function affirmVoterAttestation({
  processInstanceId,
  authUserId,
  channel = 'web',
}: EnrolmentKey & {
  channel?: EnrolmentChannel;
}): Promise<DecisionVoterEnrolment> {
  const { profileId, instance, rule } = await loadEnrolmentContext({
    processInstanceId,
    authUserId,
  });
  const row = await findRow(processInstanceId, profileId);

  if (row && isVoterEnrolled(row)) {
    return row;
  }

  if (
    !row?.taxonomyTermId &&
    (await isCategoryRequired({
      instance,
      rule,
      user: { id: authUserId },
      channel,
    }))
  ) {
    throw new ValidationError('Give an address or a category before affirming');
  }

  const enrolled =
    (await upsertEnrolment({
      processInstanceId,
      profileId,
      set: { enrolledAt: new Date() },
      // A concurrent affirmation keeps its earlier time.
      setWhere: sql`${decisionVoterEnrolments.enrolledAt} IS NULL`,
    })) ?? (await findRow(processInstanceId, profileId));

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

interface CategorySourceInput {
  instance: EnrolmentInstance;
  rule: EnrolmentRule;
  user: AccessUser;
  channel: EnrolmentChannel;
}

/**
 * The ways this decision can give the voter a category on their channel: a
 * boundary that links one (an address resolves to it), and, on the web, the
 * process's own categories (the voter picks one, where the rule allows).
 * Both read in one round trip.
 */
const getCategorySources = async ({
  instance,
  rule,
  user,
  channel,
}: CategorySourceInput): Promise<{ linked: boolean; choosable: boolean }> => {
  const [linked, categories] = await Promise.all([
    rule.boundary && instance.profileId
      ? hasLinkedDecisionBoundaries({ profileId: instance.profileId })
      : false,
    channel === 'web' && rule.chooseCategory
      ? getProcessCategories({ processInstanceId: instance.id, user })
      : [],
  ]);

  return { linked, choosable: categories.length > 0 };
};

/**
 * Whether the voter must hold a category before they affirm. `boundary` is the
 * switch that makes a category required; it binds only when the voter has a
 * way to get one on their channel. Otherwise they enrol with no category, as
 * before: a choice without `boundary` is offered, never demanded.
 */
async function isCategoryRequired(
  input: CategorySourceInput,
): Promise<boolean> {
  if (!input.rule.boundary) {
    return false;
  }
  const { linked, choosable } = await getCategorySources(input);
  return linked || choosable;
}

/** Where the web enrolment dialog opens. */
export type VoterEnrolmentWebStep =
  | 'awaiting_category'
  | 'awaiting_attestation'
  | 'enrolled';

type EnrolmentStepRow = Pick<
  DecisionVoterEnrolment,
  'taxonomyTermId' | 'enrolledAt'
> | null;

/**
 * The voter's next step, from their row (or none, which is where an empty
 * row would be) and whether they must hold a category. Without a category,
 * the category step comes first only when the voter must hold one (see
 * {@link isCategoryRequired}); an optional choice is offered on the
 * attestation step instead.
 */
export const enrolmentStepFor = ({
  row,
  categoryRequired,
}: {
  row: EnrolmentStepRow;
  categoryRequired: boolean;
}): VoterEnrolmentWebStep => {
  if (isVoterEnrolled(row)) {
    return 'enrolled';
  }
  if (row?.taxonomyTermId) {
    return 'awaiting_attestation';
  }
  return categoryRequired ? 'awaiting_category' : 'awaiting_attestation';
};

// The DB read is skipped once the row alone settles the step.
const deriveEnrolmentStep = async ({
  row,
  ...input
}: CategorySourceInput & {
  row: EnrolmentStepRow;
}): Promise<VoterEnrolmentWebStep> =>
  enrolmentStepFor({
    row,
    categoryRequired:
      !isVoterEnrolled(row) &&
      !row?.taxonomyTermId &&
      (await isCategoryRequired(input)),
  });

/** The SMS steps: an address is the only way SMS places a ballot. */
export type VoterEnrolmentStep = 'awaiting_address' | 'awaiting_agree';

/** The web step's SMS counterpart: SMS gets its category from an address. */
export const smsEnrolmentStepFor = (
  step: VoterEnrolmentWebStep,
): VoterEnrolmentStep =>
  step === 'awaiting_category' ? 'awaiting_address' : 'awaiting_agree';

export async function pendingEnrolmentStep({
  processInstanceId,
  authUserId,
  taxonomyTermId,
  rule,
}: EnrolmentKey & {
  taxonomyTermId: string | null;
  rule: EnrolmentRule;
}): Promise<VoterEnrolmentStep> {
  const instance = await db.query.processInstances.findFirst({
    where: { id: processInstanceId },
    columns: { id: true, profileId: true },
  });

  if (!instance) {
    throw new NotFoundError('Process instance', processInstanceId);
  }

  const step = await deriveEnrolmentStep({
    row: { taxonomyTermId, enrolledAt: null },
    instance,
    rule,
    user: { id: authUserId },
    channel: 'sms',
  });

  return smsEnrolmentStepFor(step);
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

  const row = await upsertEnrolment({
    processInstanceId,
    profileId,
    set: { taxonomyTermId },
    setWhere: sql`${decisionVoterEnrolments.enrolledAt} IS NULL`,
  });

  if (!row) {
    throw new ValidationError('You are already enrolled in this decision');
  }

  return row;
}

export interface VoterEnrolmentState {
  /** Null when the current phase has no enrolment step. */
  rule: EnrolmentRule | null;
  /** Null when the caller has no session or no individual profile. */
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
 */
export async function getVoterEnrolmentState({
  processInstanceId,
  user,
}: {
  processInstanceId: string;
  user: User | undefined;
}): Promise<VoterEnrolmentState> {
  const [{ instance, rule }, profileId] = await Promise.all([
    loadInstanceRule({ processInstanceId, user }),
    user ? findIndividualProfileId(user.id) : null,
  ]);

  if (!rule || !user || !profileId) {
    return { rule, enrolment: null };
  }

  const row =
    (await db.query.decisionVoterEnrolments.findFirst({
      where: { processInstanceId, profileId },
      with: { taxonomyTerm: { columns: { label: true } } },
    })) ?? null;
  const step = await deriveEnrolmentStep({
    row,
    instance,
    rule,
    user,
    channel: 'web',
  });

  return {
    rule,
    enrolment: {
      step,
      taxonomyTermId: row?.taxonomyTermId ?? null,
      termLabel: row?.taxonomyTerm?.label ?? null,
      enrolledAt: row?.enrolledAt ?? null,
    },
  };
}

/** The caller's individual profile, or null for a session without one. */
const findIndividualProfileId = async (
  authUserId: string,
): Promise<string | null> => {
  try {
    return await getIndividualProfileId(authUserId);
  } catch (error) {
    if (error instanceof UnauthorizedError) {
      return null;
    }
    throw error;
  }
};
