import { db, sql } from '@op/db/client';
import {
  type DecisionVoterEnrolment,
  decisionVoterEnrolments,
} from '@op/db/schema';
import { logger } from '@op/logging';
import type { User } from '@op/supabase/lib';
import { type AccessZonePermissionInput, permission } from 'access-zones';
import type { SQL } from 'drizzle-orm';

import {
  AlreadyEnrolledError,
  NotFoundError,
  ValidationError,
} from '../../utils';
import {
  type AccessUser,
  assertInstanceProfileAccess,
  getIndividualProfileId,
  getUserSession,
} from '../access';
import { getGeocoder } from './geocoder';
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

// The one voter geocoder, shared with SMS; it never caches an address.
const defaultGeocode: Geocode = (address) => getGeocoder()(address);

const nowUtc = () => sql`(now() AT TIME ZONE 'utc'::text)`;

// The category is fixed once the voter has affirmed (ADR 0008): every write
// before the affirmation applies only while this holds.
const notYetEnrolled = sql`${decisionVoterEnrolments.enrolledAt} IS NULL`;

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

const findRowWithTerm = (processInstanceId: string, profileId: string) =>
  db.query.decisionVoterEnrolments.findFirst({
    where: { processInstanceId, profileId },
    with: { taxonomyTerm: { columns: { label: true } } },
  });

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

/**
 * Sets the voter's category, opening the row where they have none. Refused
 * once the voter has affirmed: the attestation covered the category they held
 * then. Both the address and the direct choice land here.
 */
const setEnrolmentTerm = async ({
  processInstanceId,
  profileId,
  taxonomyTermId,
}: {
  processInstanceId: string;
  profileId: string;
  taxonomyTermId: string | null;
}): Promise<DecisionVoterEnrolment> => {
  const row = await upsertEnrolment({
    processInstanceId,
    profileId,
    set: { taxonomyTermId },
    setWhere: notYetEnrolled,
  });

  if (!row) {
    throw new AlreadyEnrolledError();
  }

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
  return (await findRowWithTerm(processInstanceId, profileId)) ?? null;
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
  channel = 'web',
}: EnrolmentKey & {
  address: string;
  geocode?: Geocode;
  channel?: EnrolmentChannel;
}): Promise<AddressResolution> {
  const { profileId, instance, rule } = await loadEnrolmentContext({
    processInstanceId,
    authUserId,
  });

  // Opens the row, and refuses before the lookup once the voter has affirmed.
  const opened = await upsertEnrolment({
    processInstanceId,
    profileId,
    setWhere: notYetEnrolled,
  });
  if (!opened) {
    throw new AlreadyEnrolledError();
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

  const boundary =
    instance.profileId &&
    (await hasDecisionBoundaries({ profileId: instance.profileId }))
      ? await resolveBoundary({
          lat: point.lat,
          lng: point.lng,
          profileId: instance.profileId,
        })
      : null;
  const taxonomyTermId = boundary?.taxonomyTermId ?? null;

  // An address that places the voter in no category is outside the vote
  // where they must hold one, however the decision gives it: a web voter
  // who may choose is sent to the choice instead.
  if (
    !taxonomyTermId &&
    (await isCategoryRequired({
      instance,
      rule,
      user: { id: authUserId },
      channel,
    }))
  ) {
    return { status: 'outside' };
  }

  // A category from the address replaces one chosen before; an address that
  // gives none keeps it. Refused at the write once an affirmation has landed
  // during the lookup, since it fixed the category the voter held then.
  if (taxonomyTermId) {
    await setEnrolmentTerm({ processInstanceId, profileId, taxonomyTermId });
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
      setWhere: notYetEnrolled,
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
 * Whether the voter must hold a category before they affirm. `boundary` is the
 * switch that makes a category required; it binds only when the voter has a
 * way to get one on their channel: a boundary that links a category (an
 * address resolves to it) or, on the web, the process's own categories to
 * choose from, where the rule allows. Otherwise they enrol with no category,
 * as before: a choice without `boundary` is offered, never demanded.
 */
async function isCategoryRequired({
  instance,
  rule,
  user,
  channel,
}: CategorySourceInput): Promise<boolean> {
  if (!rule.boundary) {
    return false;
  }
  if (
    instance.profileId &&
    (await hasLinkedDecisionBoundaries({ profileId: instance.profileId }))
  ) {
    return true;
  }
  if (channel !== 'web' || !rule.chooseCategory) {
    return false;
  }
  const categories = await getProcessCategories({
    processInstanceId: instance.id,
    user,
  });
  return categories.length > 0;
}

/** Where the web enrolment dialog opens. */
export const VOTER_ENROLMENT_WEB_STEPS = [
  'awaiting_category',
  'awaiting_attestation',
  'enrolled',
] as const;
export type VoterEnrolmentWebStep = (typeof VOTER_ENROLMENT_WEB_STEPS)[number];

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

// Only a voter the row leaves at the category step needs the DB read.
const deriveEnrolmentStep = async ({
  row,
  ...input
}: CategorySourceInput & {
  row: EnrolmentStepRow;
}): Promise<VoterEnrolmentWebStep> => {
  const step = enrolmentStepFor({ row, categoryRequired: true });
  if (step !== 'awaiting_category') {
    return step;
  }
  return (await isCategoryRequired(input))
    ? 'awaiting_category'
    : 'awaiting_attestation';
};

/** The SMS steps: an address is the only way SMS places a ballot. */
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

  return setEnrolmentTerm({ processInstanceId, profileId, taxonomyTermId });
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
  // The caller's own row is read alongside the access check; it is only
  // returned once that check has passed.
  const profileIdRead = user
    ? findIndividualProfileId(user.id)
    : Promise.resolve(null);
  const [{ instance, rule }, profileId, row] = await Promise.all([
    loadInstanceRule({ processInstanceId, user }),
    profileIdRead,
    profileIdRead.then((id) =>
      id ? findRowWithTerm(processInstanceId, id) : null,
    ),
  ]);

  if (!rule || !user || !profileId) {
    return { rule, enrolment: null };
  }

  const step = await deriveEnrolmentStep({
    row: row ?? null,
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
): Promise<string | null> =>
  (await getUserSession({ authUserId }))?.user?.profileId ?? null;
