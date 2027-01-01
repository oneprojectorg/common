import { TestDecisionsDataManager } from '@op/common/testing';
import {
  createDecisionBoundary,
  ensureProposalCategoryTerms,
} from '@op/common/testing/data';
import { db, eq, inArray } from '@op/db/client';
import { ProcessStatus, processInstances, taxonomyTerms } from '@op/db/schema';
import { describe, expect, it, vi } from 'vitest';

import { isRecord } from '../../utils/isRecord';
import type { DecisionSchemaDefinition } from './schemas/types';
import { updateDecisionInstance } from './updateDecisionInstance';
import {
  type AddressSearch,
  type Geocode,
  affirmVoterAttestation,
  chooseVoterCategory,
  findPendingVoterEnrolment,
  findVoterEnrolment,
  getVoterEnrolmentState,
  isVoterEnrolled,
  pendingEnrolmentStep,
  resolveVoterAddress,
  startVoterEnrolment,
  suggestVoterAddresses,
} from './voterEnrolment';

const ATTESTATION = 'I affirm that I meet the eligibility requirements.';

const INSIDE = { lat: 40.5, lng: -73.5 };
const OUTSIDE = { lat: 10, lng: 10 };

const geocodeTo =
  (points: ReadonlyArray<{ lat: number; lng: number }>): Geocode =>
  async () =>
    points.map((point) => ({ ...point, address: 'a formatted address' }));

const enrolmentSchema = (
  boundary: boolean,
  chooseCategory = false,
): DecisionSchemaDefinition => ({
  id: 'voter-enrolment',
  version: '1.0.0',
  name: 'Voter enrolment',
  description: 'A voting phase that requires enrolment',
  phases: [
    {
      id: 'submission',
      name: 'Submission',
      rules: { proposals: { submit: true }, voting: { submit: false } },
    },
    {
      id: 'voting',
      name: 'Voting',
      rules: {
        proposals: { submit: false },
        voting: {
          submit: true,
          enrolment: { attestation: ATTESTATION, boundary, chooseCategory },
        },
      },
    },
  ],
});

const seedVotingDecision = async (
  testData: TestDecisionsDataManager,
  {
    boundary,
    withBoundaries,
    label,
    onTestFinished,
    chooseCategory = false,
    categoryLabels = [],
    proposalTemplate,
  }: {
    boundary: boolean;
    withBoundaries: boolean;
    label: string;
    onTestFinished: (fn: () => Promise<void>) => void;
    chooseCategory?: boolean;
    categoryLabels?: string[];
    proposalTemplate?: Record<string, unknown>;
  },
) => {
  const setup = await testData.createDecisionSetup({
    instanceCount: 1,
    grantAccess: true,
    status: ProcessStatus.PUBLISHED,
    processSchema: enrolmentSchema(boundary, chooseCategory),
    proposalTemplate,
  });
  const instanceId = setup.instance.instance.id;
  const instanceProfileId = setup.instance.instance.profileId;
  if (!instanceProfileId) {
    throw new Error('Instance has no profile');
  }
  const categoryTerms = await seedProcessCategories({
    instanceId,
    labels: categoryLabels,
    onTestFinished,
  });
  let seededBoundary: Awaited<
    ReturnType<typeof createDecisionBoundary>
  > | null = null;
  if (withBoundaries) {
    const [term] = await ensureProposalCategoryTerms([`Area 5 ${label}`]);
    onTestFinished(async () => {
      await db
        .delete(taxonomyTerms)
        .where(eq(taxonomyTerms.id, term!.taxonomyTermId));
    });
    seededBoundary = await createDecisionBoundary({
      profileId: instanceProfileId,
      name: `Area 5 ${label}`,
      taxonomyTermId: term!.taxonomyTermId,
    });
  }
  await testData.advancePhase({
    instanceId,
    fromPhaseId: 'submission',
    toPhaseId: 'voting',
  });
  return {
    setup,
    instanceId,
    authUserId: setup.user.id,
    seededBoundary,
    categoryTerms,
  };
};

// Must run before any read of the categories, which are cached per instance.
const seedProcessCategories = async ({
  instanceId,
  labels,
  onTestFinished,
}: {
  instanceId: string;
  labels: string[];
  onTestFinished: (fn: () => Promise<void>) => void;
}) => {
  if (labels.length === 0) {
    return [];
  }
  const terms = await ensureProposalCategoryTerms(labels);
  onTestFinished(async () => {
    await db.delete(taxonomyTerms).where(
      inArray(
        taxonomyTerms.id,
        terms.map((term) => term.taxonomyTermId),
      ),
    );
  });
  const instance = await db.query.processInstances.findFirst({
    where: { id: instanceId },
    columns: { instanceData: true },
  });
  const stored = instance?.instanceData;
  const instanceData = isRecord(stored) ? stored : {};
  await db
    .update(processInstances)
    .set({
      instanceData: {
        ...instanceData,
        config: {
          ...(isRecord(instanceData.config) ? instanceData.config : {}),
          categories: labels.map((label) => ({
            id: label,
            label,
            description: '',
          })),
        },
      },
    })
    .where(eq(processInstances.id, instanceId));
  return terms;
};

describe.concurrent('resolveVoterAddress', () => {
  it('given a decision that requires a category, when the address geocodes inside a boundary, then the row stores that category term and awaits the affirmation', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { instanceId, authUserId, seededBoundary } = await seedVotingDecision(
      testData,
      { boundary: true, withBoundaries: true, label: task.id, onTestFinished },
    );

    const result = await resolveVoterAddress({
      processInstanceId: instanceId,
      authUserId,
      address: '375 S High St, Columbus, OH 43215',
      geocode: geocodeTo([INSIDE]),
    });

    expect(result).toEqual({
      status: 'resolved',
      boundary: { id: seededBoundary!.id, name: seededBoundary!.name },
    });
    const row = await findVoterEnrolment({
      processInstanceId: instanceId,
      authUserId,
    });
    expect(row).toMatchObject({
      taxonomyTermId: seededBoundary!.taxonomyTermId,
      enrolledAt: null,
    });
    expect(isVoterEnrolled(row)).toBe(false);
  });

  it('given the voter affirms while an address is being looked up, when the lookup lands, then it is refused and the category they affirmed with stays', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { instanceId, authUserId, seededBoundary } = await seedVotingDecision(
      testData,
      { boundary: true, withBoundaries: true, label: task.id, onTestFinished },
    );
    const key = { processInstanceId: instanceId, authUserId };
    await resolveVoterAddress({
      ...key,
      address: '375 S High St, Columbus, OH 43215',
      geocode: geocodeTo([INSIDE]),
    });

    await expect(
      resolveVoterAddress({
        ...key,
        address: '375 S High St, Columbus, OH 43215, Apt 2',
        geocode: async () => {
          // The affirmation lands between the enrolled check and the write.
          await affirmVoterAttestation(key);
          return [INSIDE];
        },
      }),
    ).rejects.toMatchObject({ name: 'AlreadyEnrolledError' });
    await expect(findVoterEnrolment(key)).resolves.toMatchObject({
      taxonomyTermId: seededBoundary!.taxonomyTermId,
    });
  });

  it('given the address geocodes to nothing, then the result says so and the row stores no category', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { instanceId, authUserId } = await seedVotingDecision(testData, {
      boundary: true,
      withBoundaries: true,
      label: task.id,
      onTestFinished,
    });

    const result = await resolveVoterAddress({
      processInstanceId: instanceId,
      authUserId,
      address: 'nowhere at all',
      geocode: geocodeTo([]),
    });

    expect(result).toEqual({ status: 'not_found' });
    await expect(
      findVoterEnrolment({ processInstanceId: instanceId, authUserId }),
    ).resolves.toMatchObject({ taxonomyTermId: null, enrolledAt: null });
  });

  it('given the geocoder is down, then the result says the lookup failed instead of blaming the address', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { instanceId, authUserId } = await seedVotingDecision(testData, {
      boundary: true,
      withBoundaries: true,
      label: task.id,
      onTestFinished,
    });

    const result = await resolveVoterAddress({
      processInstanceId: instanceId,
      authUserId,
      address: '375 S High St',
      geocode: () => Promise.reject(new Error('quota exhausted')),
    });

    expect(result).toEqual({ status: 'lookup_failed' });
    await expect(
      findVoterEnrolment({ processInstanceId: instanceId, authUserId }),
    ).resolves.toMatchObject({ taxonomyTermId: null, enrolledAt: null });
  });

  it('given a decision that requires a category, when the address falls outside every boundary, then the result says so and the row stores no category', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { instanceId, authUserId } = await seedVotingDecision(testData, {
      boundary: true,
      withBoundaries: true,
      label: task.id,
      onTestFinished,
    });

    const result = await resolveVoterAddress({
      processInstanceId: instanceId,
      authUserId,
      address: 'far away',
      geocode: geocodeTo([OUTSIDE]),
    });

    expect(result).toEqual({ status: 'outside' });
    await expect(
      findVoterEnrolment({ processInstanceId: instanceId, authUserId }),
    ).resolves.toMatchObject({ taxonomyTermId: null, enrolledAt: null });
  });

  it('given a decision that requires a category but has imported no boundaries, when the address is found, then the voter moves on with no category and can enrol', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { instanceId, authUserId } = await seedVotingDecision(testData, {
      boundary: true,
      withBoundaries: false,
      label: task.id,
      onTestFinished,
    });

    const result = await resolveVoterAddress({
      processInstanceId: instanceId,
      authUserId,
      address: 'far away',
      geocode: geocodeTo([OUTSIDE]),
    });

    expect(result).toEqual({ status: 'resolved', boundary: null });
    const enrolled = await affirmVoterAttestation({
      processInstanceId: instanceId,
      authUserId,
    });
    expect(enrolled.taxonomyTermId).toBeNull();
    expect(enrolled.enrolledAt).not.toBeNull();
  });

  it('given a decision that does not require a category, when the address falls outside every boundary, then the voter still moves on to the attestation', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { instanceId, authUserId } = await seedVotingDecision(testData, {
      boundary: false,
      withBoundaries: true,
      label: task.id,
      onTestFinished,
    });

    const result = await resolveVoterAddress({
      processInstanceId: instanceId,
      authUserId,
      address: 'far away',
      geocode: geocodeTo([OUTSIDE]),
    });

    expect(result).toEqual({ status: 'resolved', boundary: null });
  });
});

describe.concurrent('resolveVoterAddress with a choice', () => {
  it('given a rule with an address and a choice but no linked boundary, when the address resolves, then it is outside and the voter is left to choose', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { instanceId, authUserId, setup } = await seedVotingDecision(
      testData,
      {
        boundary: true,
        withBoundaries: false,
        chooseCategory: true,
        categoryLabels: [`Area A ${task.id}`],
        label: task.id,
        onTestFinished,
      },
    );
    const key = { processInstanceId: instanceId, authUserId };

    const result = await resolveVoterAddress({
      ...key,
      address: 'anywhere',
      geocode: geocodeTo([INSIDE]),
    });

    expect(result).toEqual({ status: 'outside' });
    await expect(
      getVoterEnrolmentState({
        processInstanceId: instanceId,
        user: setup.user,
      }),
    ).resolves.toMatchObject({
      enrolment: { step: 'awaiting_category', taxonomyTermId: null },
    });
  });

  it('given a chosen category, when an address that gives no category resolves, then the choice is kept', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { instanceId, authUserId, categoryTerms } = await seedVotingDecision(
      testData,
      {
        boundary: false,
        withBoundaries: true,
        chooseCategory: true,
        categoryLabels: [`Area A ${task.id}`],
        label: task.id,
        onTestFinished,
      },
    );
    const key = { processInstanceId: instanceId, authUserId };
    const chosen = categoryTerms[0]!;
    await chooseVoterCategory({
      ...key,
      taxonomyTermId: chosen.taxonomyTermId,
    });

    const result = await resolveVoterAddress({
      ...key,
      address: 'far away',
      geocode: geocodeTo([OUTSIDE]),
    });

    expect(result).toEqual({ status: 'resolved', boundary: null });
    await expect(findVoterEnrolment(key)).resolves.toMatchObject({
      taxonomyTermId: chosen.taxonomyTermId,
      enrolledAt: null,
    });
  });
});

describe.concurrent('affirmVoterAttestation', () => {
  it('given a category the voter must choose, when they affirm without one, then it is refused however they enrol', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { instanceId, authUserId } = await seedVotingDecision(testData, {
      boundary: true,
      withBoundaries: false,
      chooseCategory: true,
      categoryLabels: [`Area A ${task.id}`],
      label: task.id,
      onTestFinished,
    });
    const key = { processInstanceId: instanceId, authUserId };
    await startVoterEnrolment(key);

    await expect(affirmVoterAttestation(key)).rejects.toMatchObject({
      name: 'ValidationError',
    });
    await expect(findVoterEnrolment(key)).resolves.toMatchObject({
      enrolledAt: null,
    });
  });

  it('given a category from linked boundaries, when an SMS voter has none, then SMS still waits for the address', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { instanceId, authUserId } = await seedVotingDecision(testData, {
      boundary: true,
      withBoundaries: true,
      label: task.id,
      onTestFinished,
    });
    const key = { processInstanceId: instanceId, authUserId };
    const rule = {
      attestation: ATTESTATION,
      boundary: true,
      chooseCategory: false,
    };

    await expect(
      pendingEnrolmentStep({ ...key, taxonomyTermId: null, rule }),
    ).resolves.toBe('awaiting_address');
    await expect(affirmVoterAttestation(key)).rejects.toMatchObject({
      name: 'ValidationError',
    });
  });

  it('given the voter has given an address, when they affirm, then the row is enrolled with the time and a second affirmation changes nothing', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { instanceId, authUserId } = await seedVotingDecision(testData, {
      boundary: false,
      withBoundaries: false,
      label: task.id,
      onTestFinished,
    });
    const key = { processInstanceId: instanceId, authUserId };
    await resolveVoterAddress({
      ...key,
      address: 'anywhere',
      geocode: geocodeTo([INSIDE]),
    });

    const enrolled = await affirmVoterAttestation(key);

    expect(enrolled.enrolledAt).not.toBeNull();
    expect(isVoterEnrolled(enrolled)).toBe(true);
    await expect(affirmVoterAttestation(key)).resolves.toMatchObject({
      enrolledAt: enrolled.enrolledAt,
    });
  });

  it('given no enrolment row yet and no category required, when the voter affirms, then the row is opened and enrolled in one write', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { instanceId, authUserId } = await seedVotingDecision(testData, {
      boundary: false,
      withBoundaries: false,
      label: task.id,
      onTestFinished,
    });

    const enrolled = await affirmVoterAttestation({
      processInstanceId: instanceId,
      authUserId,
    });

    expect(isVoterEnrolled(enrolled)).toBe(true);
    expect(enrolled.taxonomyTermId).toBeNull();
    await expect(
      findVoterEnrolment({ processInstanceId: instanceId, authUserId }),
    ).resolves.toMatchObject({ id: enrolled.id });
  });

  it('given a decision that requires a category, when the voter affirms before their address resolved, then the affirmation is refused', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { instanceId, authUserId } = await seedVotingDecision(testData, {
      boundary: true,
      withBoundaries: true,
      label: task.id,
      onTestFinished,
    });
    const key = { processInstanceId: instanceId, authUserId };
    await startVoterEnrolment(key);

    await expect(affirmVoterAttestation(key)).rejects.toMatchObject({
      name: 'ValidationError',
    });
    await expect(findVoterEnrolment(key)).resolves.toMatchObject({
      enrolledAt: null,
    });
  });

  it('given a decision with no enrolment rule, when an address is offered, then the service refuses because there is no step to take', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
      status: ProcessStatus.PUBLISHED,
    });

    await expect(
      resolveVoterAddress({
        processInstanceId: setup.instance.instance.id,
        authUserId: setup.user.id,
        address: 'anywhere',
        geocode: geocodeTo([INSIDE]),
      }),
    ).rejects.toMatchObject({ name: 'ValidationError' });
    await expect(
      findVoterEnrolment({
        processInstanceId: setup.instance.instance.id,
        authUserId: setup.user.id,
      }),
    ).resolves.toBeNull();
  });
});

describe.concurrent('a rewritten attestation', () => {
  it('given an enrolled voter, when an admin rewrites the attestation, then the voter stays enrolled because the row records only the time', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, instanceId, authUserId } = await seedVotingDecision(
      testData,
      {
        boundary: false,
        withBoundaries: false,
        label: task.id,
        onTestFinished,
      },
    );
    const key = { processInstanceId: instanceId, authUserId };
    await resolveVoterAddress({
      ...key,
      address: 'anywhere',
      geocode: geocodeTo([INSIDE]),
    });
    await affirmVoterAttestation(key);

    await updateDecisionInstance({
      instanceId,
      phases: [
        { phaseId: 'submission' },
        {
          phaseId: 'voting',
          rules: {
            voting: {
              submit: true,
              enrolment: { attestation: `New words ${task.id}.` },
            },
          },
        },
      ],
      user: setup.user,
    });

    const row = await findVoterEnrolment(key);
    expect(isVoterEnrolled(row)).toBe(true);
    await expect(startVoterEnrolment(key)).resolves.toMatchObject({
      enrolledAt: row!.enrolledAt,
    });
  });
});

describe.concurrent('which pending registration a reply belongs to', () => {
  it('given registrations waiting in two decisions, when the voter starts the older one again, then it is the pending registration', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const older = await seedVotingDecision(testData, {
      boundary: false,
      withBoundaries: false,
      label: `older ${task.id}`,
      onTestFinished,
    });
    const newer = await seedVotingDecision(testData, {
      boundary: false,
      withBoundaries: false,
      label: `newer ${task.id}`,
      onTestFinished,
    });
    const authUserId = older.authUserId;
    // The same voter must be able to read both decisions to enrol in both.
    await testData.grantProfileAccess(
      newer.setup.instance.profileId,
      authUserId,
      older.setup.userEmail,
      false,
    );
    await startVoterEnrolment({
      processInstanceId: older.instanceId,
      authUserId,
    });
    await startVoterEnrolment({
      processInstanceId: newer.instanceId,
      authUserId,
    });
    await expect(
      findPendingVoterEnrolment({ authUserId }),
    ).resolves.toMatchObject({
      processInstanceId: newer.instanceId,
    });

    await startVoterEnrolment({
      processInstanceId: older.instanceId,
      authUserId,
    });

    await expect(
      findPendingVoterEnrolment({ authUserId }),
    ).resolves.toMatchObject({
      processInstanceId: older.instanceId,
    });
  });
});

describe.concurrent('category gating follows linked boundaries', () => {
  it('given a category decision whose boundaries carry no linked category, when the address matches one, then the voter moves on and enrols with no category', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
      status: ProcessStatus.PUBLISHED,
      processSchema: enrolmentSchema(true),
    });
    const instanceId = setup.instance.instance.id;
    await createDecisionBoundary({
      profileId: setup.instance.profileId,
      name: `Unlinked ${task.id}`,
    });
    await testData.advancePhase({
      instanceId,
      fromPhaseId: 'submission',
      toPhaseId: 'voting',
    });
    const key = { processInstanceId: instanceId, authUserId: setup.user.id };

    const result = await resolveVoterAddress({
      ...key,
      address: 'inside the unlinked boundary',
      geocode: geocodeTo([INSIDE]),
    });

    expect(result).toMatchObject({ status: 'resolved' });
    const enrolled = await affirmVoterAttestation(key);
    expect(enrolled.taxonomyTermId).toBeNull();
    expect(enrolled.enrolledAt).not.toBeNull();
  });

  it('given a category decision with linked categories, when the address falls in a boundary with no linked category, then the result says outside', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { instanceId, authUserId } = await seedVotingDecision(testData, {
      boundary: true,
      withBoundaries: true,
      label: task.id,
      onTestFinished,
    });
    const instanceProfileId = await db.query.processInstances
      .findFirst({ where: { id: instanceId }, columns: { profileId: true } })
      .then((row) => row?.profileId);
    await createDecisionBoundary({
      profileId: instanceProfileId!,
      name: `Unlinked ${task.id}`,
      ring: [
        [10, 10],
        [11, 10],
        [11, 11],
        [10, 11],
        [10, 10],
      ],
    });

    const result = await resolveVoterAddress({
      processInstanceId: instanceId,
      authUserId,
      address: 'inside the unlinked boundary',
      geocode: geocodeTo([OUTSIDE]),
    });

    expect(result).toEqual({ status: 'outside' });
    await expect(
      affirmVoterAttestation({ processInstanceId: instanceId, authUserId }),
    ).rejects.toMatchObject({ name: 'ValidationError' });
  });
});

describe.concurrent('chooseVoterCategory', () => {
  it('given a rule that lets voters choose, when the voter picks one of the process categories, then the row stores that term and awaits the affirmation', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { instanceId, authUserId, categoryTerms } = await seedVotingDecision(
      testData,
      {
        boundary: true,
        withBoundaries: false,
        chooseCategory: true,
        categoryLabels: [`Area A ${task.id}`, `Area B ${task.id}`],
        label: task.id,
        onTestFinished,
      },
    );
    const chosen = categoryTerms[1]!;

    const row = await chooseVoterCategory({
      processInstanceId: instanceId,
      authUserId,
      taxonomyTermId: chosen.taxonomyTermId,
    });

    expect(row).toMatchObject({
      taxonomyTermId: chosen.taxonomyTermId,
      enrolledAt: null,
    });
    const enrolled = await affirmVoterAttestation({
      processInstanceId: instanceId,
      authUserId,
    });
    expect(enrolled.taxonomyTermId).toBe(chosen.taxonomyTermId);
    expect(isVoterEnrolled(enrolled)).toBe(true);
  });

  it('given a term that is not one of the process categories, when the voter picks it, then the choice is refused and nothing is stored', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { instanceId, authUserId } = await seedVotingDecision(testData, {
      boundary: true,
      withBoundaries: false,
      chooseCategory: true,
      categoryLabels: [`Area A ${task.id}`],
      label: task.id,
      onTestFinished,
    });
    const [elsewhere] = await ensureProposalCategoryTerms([
      `Elsewhere ${task.id}`,
    ]);
    onTestFinished(async () => {
      await db
        .delete(taxonomyTerms)
        .where(eq(taxonomyTerms.id, elsewhere!.taxonomyTermId));
    });

    await expect(
      chooseVoterCategory({
        processInstanceId: instanceId,
        authUserId,
        taxonomyTermId: elsewhere!.taxonomyTermId,
      }),
    ).rejects.toMatchObject({ name: 'ValidationError' });
    await expect(
      findVoterEnrolment({ processInstanceId: instanceId, authUserId }),
    ).resolves.toBeNull();
  });

  it('given a rule that does not let voters choose, when the voter picks a process category, then the choice is refused', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { instanceId, authUserId, categoryTerms } = await seedVotingDecision(
      testData,
      {
        boundary: true,
        withBoundaries: false,
        categoryLabels: [`Area A ${task.id}`],
        label: task.id,
        onTestFinished,
      },
    );

    await expect(
      chooseVoterCategory({
        processInstanceId: instanceId,
        authUserId,
        taxonomyTermId: categoryTerms[0]!.taxonomyTermId,
      }),
    ).rejects.toMatchObject({ name: 'ValidationError' });
    await expect(
      findVoterEnrolment({ processInstanceId: instanceId, authUserId }),
    ).resolves.toBeNull();
  });

  it('given an enrolled voter, when they pick another category or give another address, then both are refused and the category they affirmed stays', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { instanceId, authUserId, categoryTerms } = await seedVotingDecision(
      testData,
      {
        boundary: true,
        withBoundaries: true,
        chooseCategory: true,
        categoryLabels: [`Area A ${task.id}`, `Area B ${task.id}`],
        label: task.id,
        onTestFinished,
      },
    );
    const key = { processInstanceId: instanceId, authUserId };
    const [first, second] = categoryTerms;
    await chooseVoterCategory({
      ...key,
      taxonomyTermId: first!.taxonomyTermId,
    });
    await affirmVoterAttestation(key);

    await expect(
      chooseVoterCategory({ ...key, taxonomyTermId: second!.taxonomyTermId }),
    ).rejects.toMatchObject({ name: 'AlreadyEnrolledError' });
    await expect(
      resolveVoterAddress({
        ...key,
        address: 'inside the linked boundary',
        geocode: geocodeTo([INSIDE]),
      }),
    ).rejects.toMatchObject({ name: 'AlreadyEnrolledError' });
    await expect(findVoterEnrolment(key)).resolves.toMatchObject({
      taxonomyTermId: first!.taxonomyTermId,
    });
  });

  it('given a caller who cannot read the decision, when they pick a category, then they are refused and nothing is stored', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { instanceId, categoryTerms } = await seedVotingDecision(testData, {
      boundary: false,
      withBoundaries: false,
      chooseCategory: true,
      categoryLabels: [`Area A ${task.id}`],
      label: task.id,
      onTestFinished,
    });
    const outsider = await testData.createDecisionSetup();

    await expect(
      chooseVoterCategory({
        processInstanceId: instanceId,
        authUserId: outsider.user.id,
        taxonomyTermId: categoryTerms[0]!.taxonomyTermId,
      }),
    ).rejects.toMatchObject({ name: 'UnauthorizedError' });
    await expect(
      findVoterEnrolment({
        processInstanceId: instanceId,
        authUserId: outsider.user.id,
      }),
    ).resolves.toBeNull();
  });
});

describe.concurrent('getVoterEnrolmentState', () => {
  it('given a phase with no enrolment rule, then there is neither a rule nor an enrolment', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
      status: ProcessStatus.PUBLISHED,
    });

    await expect(
      getVoterEnrolmentState({
        processInstanceId: setup.instance.instance.id,
        user: setup.user,
      }),
    ).resolves.toEqual({ rule: null, enrolment: null });
  });

  it('given a public decision and a caller with no session, then the rule comes back without an enrolment', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, instanceId } = await seedVotingDecision(testData, {
      boundary: false,
      withBoundaries: false,
      chooseCategory: true,
      label: task.id,
      onTestFinished,
    });
    await testData.makeDecisionPublic(setup.instance.profileId);

    await expect(
      getVoterEnrolmentState({
        processInstanceId: instanceId,
        user: undefined,
      }),
    ).resolves.toEqual({
      rule: { attestation: ATTESTATION, boundary: false, chooseCategory: true },
      enrolment: null,
    });
  });

  it('given a decision that is not public and a caller with no session, then the read is refused', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { instanceId } = await seedVotingDecision(testData, {
      boundary: false,
      withBoundaries: false,
      label: task.id,
      onTestFinished,
    });

    await expect(
      getVoterEnrolmentState({
        processInstanceId: instanceId,
        user: undefined,
      }),
    ).rejects.toMatchObject({ name: 'UnauthorizedError' });
  });

  it('given another voter has enrolled, when a caller who has not started reads the state, then they get no enrolment', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, instanceId, authUserId } = await seedVotingDecision(
      testData,
      {
        boundary: false,
        withBoundaries: false,
        label: task.id,
        onTestFinished,
      },
    );
    await startVoterEnrolment({ processInstanceId: instanceId, authUserId });
    await affirmVoterAttestation({ processInstanceId: instanceId, authUserId });
    await testData.makeDecisionPublic(setup.instance.profileId);
    const other = await testData.createDecisionSetup();

    await expect(
      getVoterEnrolmentState({
        processInstanceId: instanceId,
        user: other.user,
      }),
    ).resolves.toMatchObject({
      enrolment: { taxonomyTermId: null, enrolledAt: null },
    });
  });

  it.for([
    {
      rule: 'an attestation alone',
      boundary: false,
      withBoundaries: false,
      chooseCategory: false,
      withCategories: false,
      step: 'awaiting_attestation',
    },
    {
      rule: 'a required category but no boundaries and no choice',
      boundary: true,
      withBoundaries: false,
      chooseCategory: false,
      withCategories: false,
      step: 'awaiting_attestation',
    },
    {
      rule: 'a required category from linked boundaries',
      boundary: true,
      withBoundaries: true,
      chooseCategory: false,
      withCategories: false,
      step: 'awaiting_category',
    },
    {
      rule: 'an optional category the voter may choose',
      boundary: false,
      withBoundaries: false,
      chooseCategory: true,
      withCategories: true,
      step: 'awaiting_attestation',
    },
    {
      rule: 'a required category the voter may choose',
      boundary: true,
      withBoundaries: false,
      chooseCategory: true,
      withCategories: true,
      step: 'awaiting_category',
    },
    {
      rule: 'a choice but no process categories to choose from',
      boundary: true,
      withBoundaries: false,
      chooseCategory: true,
      withCategories: false,
      step: 'awaiting_attestation',
    },
  ] as const)(
    'given $rule, when the voter has started without a category, then the dialog opens on $step',
    async (
      { boundary, withBoundaries, chooseCategory, withCategories, step },
      { task, onTestFinished },
    ) => {
      const testData = new TestDecisionsDataManager(task.id, onTestFinished);
      const { setup, instanceId, authUserId } = await seedVotingDecision(
        testData,
        {
          boundary,
          withBoundaries,
          chooseCategory,
          categoryLabels: withCategories ? [`Area A ${task.id}`] : [],
          label: task.id,
          onTestFinished,
        },
      );
      await startVoterEnrolment({ processInstanceId: instanceId, authUserId });

      await expect(
        getVoterEnrolmentState({
          processInstanceId: instanceId,
          user: setup.user,
        }),
      ).resolves.toMatchObject({
        rule: { boundary, chooseCategory },
        enrolment: { step, taxonomyTermId: null, enrolledAt: null },
      });
    },
  );

  it('given a voter who chose a category and then affirmed, then the state moves from the attestation to enrolled with the term label', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const label = `Area A ${task.id}`;
    const { setup, instanceId, authUserId, categoryTerms } =
      await seedVotingDecision(testData, {
        boundary: true,
        withBoundaries: false,
        chooseCategory: true,
        categoryLabels: [label],
        label: task.id,
        onTestFinished,
      });
    const key = { processInstanceId: instanceId, authUserId };
    const read = () =>
      getVoterEnrolmentState({
        processInstanceId: instanceId,
        user: setup.user,
      });

    await expect(read()).resolves.toMatchObject({
      enrolment: { step: 'awaiting_category', taxonomyTermId: null },
    });
    await expect(affirmVoterAttestation(key)).rejects.toMatchObject({
      name: 'ValidationError',
    });

    await chooseVoterCategory({
      ...key,
      taxonomyTermId: categoryTerms[0]!.taxonomyTermId,
    });
    await expect(read()).resolves.toMatchObject({
      enrolment: {
        step: 'awaiting_attestation',
        taxonomyTermId: categoryTerms[0]!.taxonomyTermId,
        termLabel: label,
        enrolledAt: null,
      },
    });

    await affirmVoterAttestation(key);
    await expect(read()).resolves.toMatchObject({
      enrolment: {
        step: 'enrolled',
        taxonomyTermId: categoryTerms[0]!.taxonomyTermId,
        termLabel: label,
      },
    });
  });

  it('given an optional category the voter may choose, when they affirm without one, then they enrol with no category and cannot pick one later', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, instanceId, authUserId, categoryTerms } =
      await seedVotingDecision(testData, {
        boundary: false,
        withBoundaries: false,
        chooseCategory: true,
        categoryLabels: [`Area A ${task.id}`],
        label: task.id,
        onTestFinished,
      });
    const key = { processInstanceId: instanceId, authUserId };
    await startVoterEnrolment(key);

    const enrolled = await affirmVoterAttestation(key);

    expect(enrolled.taxonomyTermId).toBeNull();
    expect(isVoterEnrolled(enrolled)).toBe(true);
    await expect(
      chooseVoterCategory({
        ...key,
        taxonomyTermId: categoryTerms[0]!.taxonomyTermId,
      }),
    ).rejects.toMatchObject({ name: 'AlreadyEnrolledError' });
    await expect(
      getVoterEnrolmentState({
        processInstanceId: instanceId,
        user: setup.user,
      }),
    ).resolves.toMatchObject({
      enrolment: { step: 'enrolled', taxonomyTermId: null },
    });
  });
});

const COLUMBUS = { lat: 39.96, lng: -82.99 };

const MAPPED_TEMPLATE = {
  type: 'object',
  properties: {
    location: {
      type: 'object',
      'x-format': 'location',
      'x-map-default': { center: COLUMBUS, zoom: 11 },
    },
  },
};

describe.concurrent('suggestVoterAddresses', () => {
  it('given a proposal map centred on the city, when the voter searches and then looks up an address, then both are biased to that centre', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { instanceId, authUserId } = await seedVotingDecision(testData, {
      boundary: true,
      withBoundaries: true,
      label: task.id,
      onTestFinished,
      proposalTemplate: MAPPED_TEMPLATE,
    });

    // Local records, not vi.fn: a concurrent sibling clears all mocks.
    const lookups: Parameters<AddressSearch>[] = [];
    const suggestions = await suggestVoterAddresses({
      processInstanceId: instanceId,
      authUserId,
      query: '90 W Broad',
      search: async (...args) => {
        lookups.push(args);
        return Array.from({ length: 8 }, (_, index) => ({
          id: `place-${index}`,
          name: `Place ${index}`,
          address: `${index} Broad St`,
        }));
      },
    });
    await resolveVoterAddress({
      processInstanceId: instanceId,
      authUserId,
      address: suggestions[0]!.address,
      geocode: async (...args) => {
        lookups.push(args);
        return [INSIDE];
      },
    });

    expect(suggestions).toHaveLength(5);
    expect(lookups).toEqual([
      ['90 W Broad', COLUMBUS],
      ['0 Broad St', COLUMBUS],
    ]);
  });

  it('given a decision that does not place voters by address, when the voter searches, then it is refused', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { instanceId, authUserId } = await seedVotingDecision(testData, {
      boundary: false,
      withBoundaries: false,
      label: task.id,
      onTestFinished,
    });
    let searched = false;

    await expect(
      suggestVoterAddresses({
        processInstanceId: instanceId,
        authUserId,
        query: '90 W Broad',
        search: async () => {
          searched = true;
          return [];
        },
      }),
    ).rejects.toMatchObject({ name: 'ValidationError' });
    expect(searched).toBe(false);
  });
});

describe.concurrent('a rule that starts requiring a category', () => {
  it('given a voter enrolled with no category, when the rule now requires one, then they are asked for one and can give it without enrolling again', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, instanceId, authUserId, categoryTerms } =
      await seedVotingDecision(testData, {
        boundary: false,
        withBoundaries: false,
        chooseCategory: true,
        categoryLabels: [`Area A ${task.id}`],
        label: task.id,
        onTestFinished,
      });
    const key = { processInstanceId: instanceId, authUserId };
    const enrolled = await affirmVoterAttestation(key);
    await updateDecisionInstance({
      instanceId,
      phases: [
        { phaseId: 'submission' },
        {
          phaseId: 'voting',
          rules: {
            voting: {
              submit: true,
              enrolment: {
                attestation: ATTESTATION,
                boundary: true,
                chooseCategory: true,
              },
            },
          },
        },
      ],
      user: setup.user,
    });
    const readState = () =>
      getVoterEnrolmentState({
        processInstanceId: instanceId,
        user: setup.user,
      });

    await expect(readState()).resolves.toMatchObject({
      enrolment: { step: 'awaiting_category', taxonomyTermId: null },
    });

    const term = categoryTerms[0]!;
    await chooseVoterCategory({ ...key, taxonomyTermId: term.taxonomyTermId });

    await expect(readState()).resolves.toMatchObject({
      enrolment: {
        step: 'enrolled',
        taxonomyTermId: term.taxonomyTermId,
        enrolledAt: enrolled.enrolledAt,
      },
    });
  });

  it('given a voter enrolled with no category, when the rule now places voters by address, then their address fills the category without enrolling again', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, instanceId, authUserId, seededBoundary } =
      await seedVotingDecision(testData, {
        boundary: false,
        withBoundaries: true,
        label: task.id,
        onTestFinished,
      });
    const key = { processInstanceId: instanceId, authUserId };
    const enrolled = await affirmVoterAttestation(key);
    await updateDecisionInstance({
      instanceId,
      phases: [
        { phaseId: 'submission' },
        {
          phaseId: 'voting',
          rules: {
            voting: {
              submit: true,
              enrolment: {
                attestation: ATTESTATION,
                boundary: true,
                chooseCategory: false,
              },
            },
          },
        },
      ],
      user: setup.user,
    });

    await expect(
      resolveVoterAddress({
        ...key,
        address: '1 Main St',
        geocode: geocodeTo([INSIDE]),
      }),
    ).resolves.toMatchObject({ status: 'resolved' });
    await expect(
      getVoterEnrolmentState({
        processInstanceId: instanceId,
        user: setup.user,
      }),
    ).resolves.toMatchObject({
      enrolment: {
        step: 'enrolled',
        taxonomyTermId: seededBoundary!.taxonomyTermId,
        enrolledAt: enrolled.enrolledAt,
      },
    });
  });
});

// Not concurrent: the spy on the shared client would break other tests' lookups.
describe('a failed category lookup', () => {
  it('given a category the voter must choose, when the category lookup fails, then the affirmation is refused', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { instanceId, authUserId } = await seedVotingDecision(testData, {
      boundary: true,
      withBoundaries: false,
      chooseCategory: true,
      categoryLabels: [`Area A ${task.id}`],
      label: task.id,
      onTestFinished,
    });
    const key = { processInstanceId: instanceId, authUserId };
    await startVoterEnrolment(key);
    const lookup = vi
      .spyOn(db.query.taxonomies, 'findFirst')
      .mockRejectedValue(new Error('category lookup failed'));
    onTestFinished(() => lookup.mockRestore());

    await expect(affirmVoterAttestation(key)).rejects.toThrow(
      'category lookup failed',
    );
    await expect(findVoterEnrolment(key)).resolves.toMatchObject({
      enrolledAt: null,
    });
  });
});
