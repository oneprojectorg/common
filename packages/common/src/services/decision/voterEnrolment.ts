import { and, db, eq, isNull, sql } from '@op/db/client';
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
import type { GeoPoint } from './forwardGeocode';
import {
  MAX_ADDRESS_SUGGESTIONS,
  getAddressSearch,
  getGeocoder,
} from './geocoder';
import { loadProcessCategories } from './getProcessCategories';
import { resolvePhases } from './instancePhases';
import {
  hasDecisionBoundaries,
  hasLinkedDecisionBoundaries,
  resolveBoundary,
} from './resolveBoundary';
import { resolveEffectiveProposalFormSchema } from './resolveProposalFormSchema';
import type { VoterEnrolmentRule } from './schemas/types';
import { getLocationFieldMapView } from './templateLocation';
import { getInstanceCurrentPhase } from './utils/instance';
import { getVoterEnrolment } from './utils/phaseSettings';

type PlaceLookup<T> = (
  query: string,
  bias?: GeoPoint,
) => Promise<ReadonlyArray<T>>;

export type Geocode = PlaceLookup<GeoPoint>;

export interface AddressSuggestion {
  id: string;
  name: string;
  address: string;
}

export type AddressSearch = PlaceLookup<AddressSuggestion>;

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

interface EnrolmentInstance {
  id: string;
  profileId: string | null;
}

const nowUtc = () => sql`(now() AT TIME ZONE 'utc'::text)`;

// The category is fixed once the voter has affirmed (ADR 0008).
const notYetEnrolled = sql`${decisionVoterEnrolments.enrolledAt} IS NULL`;
// A term is set once. An enrolled voter may fill a missing one only where
// the rule places voters by address, which is where a term becomes required.
const termStillOpen = (rule: EnrolmentRule) =>
  rule.boundary
    ? sql`${notYetEnrolled} OR ${decisionVoterEnrolments.taxonomyTermId} IS NULL`
    : notYetEnrolled;

// Read access is enough to enrol; `submitVote` checks the vote permission.
const ENROLMENT_READ: AccessZonePermissionInput = [
  { decisions: permission.ADMIN },
  { decisions: permission.READ },
];

/** `rule` is null when the current phase has no enrolment step. */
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
      processId: true,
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

  const phased = await resolvePhases({ instance });
  const phase = getInstanceCurrentPhase(phased);
  const rule: EnrolmentRule | null =
    (phase && getVoterEnrolment(phase)) ?? null;

  return { instance: phased, phase, rule };
};

const loadEnrolmentContext = async ({
  processInstanceId,
  authUserId,
}: EnrolmentKey) => {
  const [profileId, { instance, phase, rule }] = await Promise.all([
    getIndividualProfileId(authUserId),
    loadInstanceRule({ processInstanceId, user: { id: authUserId } }),
  ]);

  if (!phase || !rule) {
    throw new ValidationError('This decision has no enrolment step');
  }

  return { profileId, instance, phase, rule };
};

// The proposal map's default centre, as the proposal editor's search uses.
const findAddressBias = async (
  input: Parameters<typeof resolveEffectiveProposalFormSchema>[0],
): Promise<GeoPoint | undefined> => {
  try {
    const form = await resolveEffectiveProposalFormSchema(input);
    return getLocationFieldMapView(form?.schema)?.center;
  } catch (error) {
    logger.warn('Address search runs without a bias', { error });
    return undefined;
  }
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

/** Undefined when `setWhere` kept the update from applying. */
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

const setEnrolmentTerm = async ({
  processInstanceId,
  profileId,
  taxonomyTermId,
  rule,
}: {
  processInstanceId: string;
  profileId: string;
  taxonomyTermId: string;
  rule: EnrolmentRule;
}): Promise<DecisionVoterEnrolment> => {
  const row = await upsertEnrolment({
    processInstanceId,
    profileId,
    set: { taxonomyTermId },
    setWhere: termStillOpen(rule),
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

/** SMS starts here; the web opens the row with its first write. */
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
  geocode = getGeocoder(),
}: EnrolmentKey & {
  address: string;
  geocode?: Geocode;
}): Promise<AddressResolution> {
  const { profileId, instance, phase, rule } = await loadEnrolmentContext({
    processInstanceId,
    authUserId,
  });

  // Refuses before the lookup once the voter has affirmed with a term.
  const [opened, bias] = await Promise.all([
    upsertEnrolment({
      processInstanceId,
      profileId,
      setWhere: termStillOpen(rule),
    }),
    findAddressBias({ instance, phaseId: phase.phaseId }),
  ]);
  if (!opened) {
    throw new AlreadyEnrolledError();
  }

  let point: Awaited<ReturnType<Geocode>>[number] | undefined;
  try {
    [point] = await geocode(address, bias);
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

  // `outside` sends a web voter who may choose to the choice instead.
  if (
    !taxonomyTermId &&
    (await isCategoryRequired({
      instance,
      rule,
      user: { id: authUserId },
    }))
  ) {
    return { status: 'outside' };
  }

  // An address with no category keeps one chosen before. The write is refused
  // if an affirmation landed during the lookup.
  if (taxonomyTermId) {
    await setEnrolmentTerm({
      processInstanceId,
      profileId,
      taxonomyTermId,
      rule,
    });
  }

  return {
    status: 'resolved',
    boundary: boundary ? { id: boundary.id, name: boundary.name } : null,
  };
}

export async function suggestVoterAddresses({
  processInstanceId,
  authUserId,
  query,
  search = getAddressSearch(),
}: EnrolmentKey & {
  query: string;
  search?: AddressSearch;
}): Promise<AddressSuggestion[]> {
  const { instance, phase, rule } = await loadEnrolmentContext({
    processInstanceId,
    authUserId,
  });

  if (!rule.boundary) {
    throw new ValidationError('This decision does not place voters by address');
  }

  const suggestions = await search(
    query,
    await findAddressBias({ instance, phaseId: phase.phaseId }),
  );
  return suggestions.slice(0, MAX_ADDRESS_SUGGESTIONS);
}

/** Opens the row where the voter has none. Idempotent once enrolled. */
export async function affirmVoterAttestation({
  processInstanceId,
  authUserId,
}: EnrolmentKey): Promise<DecisionVoterEnrolment> {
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
}

// `boundary` requires a category only where the decision can give one. The
// same rule holds on every channel.
async function isCategoryRequired({
  instance,
  rule,
  user,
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
  if (!rule.chooseCategory) {
    return false;
  }
  const categories = await loadProcessCategories({
    processInstanceId: instance.id,
    user,
  });
  return categories.length > 0;
}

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

// A voter enrolled before the rule asked for a category is sent back for one.
export const enrolmentStepFor = ({
  row,
  categoryRequired,
}: {
  row: EnrolmentStepRow;
  categoryRequired: boolean;
}): VoterEnrolmentWebStep => {
  if (!row?.taxonomyTermId && categoryRequired) {
    return 'awaiting_category';
  }
  return isVoterEnrolled(row) ? 'enrolled' : 'awaiting_attestation';
};

// Only a voter the row leaves at the category step needs the category read.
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
  return enrolmentStepFor({
    row,
    categoryRequired: await isCategoryRequired(input),
  });
};

/**
 * Whether an enrolled voter lacks the category the rule now asks for. If so,
 * the row is reopened, so every channel's enrolment flow takes them back.
 */
export async function reopenIfCategoryMissing({
  row,
  ...input
}: CategorySourceInput & {
  row: Pick<
    DecisionVoterEnrolment,
    'processInstanceId' | 'profileId' | 'taxonomyTermId' | 'enrolledAt'
  >;
}): Promise<boolean> {
  if (
    !isVoterEnrolled(row) ||
    row.taxonomyTermId ||
    !(await isCategoryRequired(input))
  ) {
    return false;
  }
  await db
    .update(decisionVoterEnrolments)
    .set({ enrolledAt: null, updatedAt: nowUtc() })
    .where(
      and(
        eq(decisionVoterEnrolments.processInstanceId, row.processInstanceId),
        eq(decisionVoterEnrolments.profileId, row.profileId),
        isNull(decisionVoterEnrolments.taxonomyTermId),
      ),
    );
  return true;
}

/** SMS has no category choice; only an address gives a category. */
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

  const categories = await loadProcessCategories({
    processInstanceId,
    user: { id: authUserId },
  });

  if (!categories.some((category) => category.id === taxonomyTermId)) {
    throw new ValidationError('That category is not part of this decision');
  }

  return setEnrolmentTerm({
    processInstanceId,
    profileId,
    taxonomyTermId,
    rule,
  });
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

/** A caller with no session gets the rule alone; never another voter's row. */
export async function getVoterEnrolmentState({
  processInstanceId,
  user,
}: {
  processInstanceId: string;
  user: User | undefined;
}): Promise<VoterEnrolmentState> {
  // Read alongside the access check; returned only once it passes.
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

const findIndividualProfileId = async (
  authUserId: string,
): Promise<string | null> =>
  (await getUserSession({ authUserId }))?.user?.profileId ?? null;
