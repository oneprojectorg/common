import { TestDecisionsDataManager } from '@op/common/testing';
import {
  createDecisionBoundary,
  ensureProposalCategoryTerms,
} from '@op/common/testing/data';
import { db, eq } from '@op/db/client';
import { ProcessStatus, taxonomyTerms } from '@op/db/schema';
import { describe, expect, it } from 'vitest';

import type { DecisionSchemaDefinition } from './schemas/types';
import { updateDecisionInstance } from './updateDecisionInstance';
import {
  type Geocode,
  affirmVoterAttestation,
  enrolVoter,
  findPendingVoterEnrolment,
  findVoterEnrolment,
  isVoterEnrolled,
  pendingEnrolmentStep,
  resolveVoterAddress,
  startVoterEnrolment,
} from './voterEnrolment';

const ATTESTATION = 'I affirm that I meet the eligibility requirements.';

const INSIDE = { lat: 40.5, lng: -73.5 };
const OUTSIDE = { lat: 10, lng: 10 };

const geocodeTo =
  (points: ReadonlyArray<{ lat: number; lng: number }>): Geocode =>
  async () =>
    points.map((point) => ({ ...point, address: 'a formatted address' }));

const schemaPhases = (voting: Record<string, unknown>) => [
  {
    id: 'submission',
    name: 'Submission',
    rules: { proposals: { submit: true }, voting: { submit: false } },
  },
  {
    id: 'voting',
    name: 'Voting',
    rules: { proposals: { submit: false }, voting },
  },
];

const noEnrolmentSchema: DecisionSchemaDefinition = {
  id: 'voter-enrolment-none',
  version: '1.0.0',
  name: 'Voter enrolment none',
  description: 'A voting phase without an enrolment step',
  phases: schemaPhases({ submit: true }),
};

const enrolmentSchema = (boundary: boolean): DecisionSchemaDefinition => ({
  id: 'voter-enrolment',
  version: '1.0.0',
  name: 'Voter enrolment',
  description: 'A voting phase that requires enrolment',
  phases: schemaPhases({
    submit: true,
    enrolment: { attestation: ATTESTATION, boundary },
  }),
});

const seedVotingDecision = async (
  testData: TestDecisionsDataManager,
  {
    boundary,
    withBoundaries,
    label,
    onTestFinished,
  }: {
    boundary: boolean;
    withBoundaries: boolean;
    label: string;
    onTestFinished: (fn: () => Promise<void>) => void;
  },
) => {
  const setup = await testData.createDecisionSetup({
    instanceCount: 1,
    grantAccess: true,
    status: ProcessStatus.PUBLISHED,
    processSchema: enrolmentSchema(boundary),
  });
  const instanceId = setup.instance.instance.id;
  const instanceProfileId = setup.instance.instance.profileId;
  if (!instanceProfileId) {
    throw new Error('Instance has no profile');
  }
  let seededBoundary: Awaited<
    ReturnType<typeof createDecisionBoundary>
  > | null = null;
  if (withBoundaries) {
    const [term] = await ensureProposalCategoryTerms([`District 5 ${label}`]);
    if (!term) {
      throw new Error('No category term seeded');
    }
    onTestFinished(async () => {
      await db
        .delete(taxonomyTerms)
        .where(eq(taxonomyTerms.id, term.taxonomyTermId));
    });
    seededBoundary = await createDecisionBoundary({
      profileId: instanceProfileId,
      name: `District 5 ${label}`,
      taxonomyTermId: term.taxonomyTermId,
    });
  }
  await testData.advancePhase({
    instanceId,
    fromPhaseId: 'submission',
    toPhaseId: 'voting',
  });
  return { setup, instanceId, authUserId: setup.user.id, seededBoundary };
};

describe.concurrent('resolveVoterAddress', () => {
  it('given a decision that requires a district, when the address geocodes inside a boundary, then the row stores that district term and awaits the affirmation', async ({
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

  it('given the address geocodes to nothing, then the result says so and the row stores no district', async ({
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

  it('given a decision that requires a district, when the address falls outside every boundary, then the result says so and the row stores no district', async ({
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

  it('given a decision that requires a district but has imported no boundaries, when the address is found, then the voter moves on with no district and can enrol', async ({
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

  it('given a decision that does not require a district, when the address falls outside every boundary, then the voter still moves on to the attestation', async ({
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

describe.concurrent('affirmVoterAttestation', () => {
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

  it('given no enrolment row yet, when the voter affirms, then the affirmation is refused', async ({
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

    await expect(
      affirmVoterAttestation({ processInstanceId: instanceId, authUserId }),
    ).rejects.toMatchObject({ name: 'ValidationError' });
    await expect(
      findVoterEnrolment({ processInstanceId: instanceId, authUserId }),
    ).resolves.toBeNull();
  });

  it('given a decision that requires a district, when the voter affirms before their address resolved, then the affirmation is refused', async ({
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
      processSchema: noEnrolmentSchema,
    });
    await testData.advancePhase({
      instanceId: setup.instance.instance.id,
      fromPhaseId: 'submission',
      toPhaseId: 'voting',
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
    const newerProfileId = newer.setup.instance.instance.profileId;
    if (!newerProfileId) {
      throw new Error('Instance has no profile');
    }
    // The voter holds access to both decisions, like a real cross-decision voter.
    await testData.grantProfileAccess(
      newerProfileId,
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

describe.concurrent('district gating follows linked boundaries', () => {
  it('given a district decision whose boundaries carry no linked category, when the address matches one, then the voter moves on and enrols with no district', async ({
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
      profileId: setup.instance.instance.profileId!,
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

  it('given a district decision with linked districts, when the address falls in a boundary with no linked category, then the result says outside', async ({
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

describe.concurrent('enrolVoter', () => {
  it('given no district requirement, when the voter enrols in one step, then the row is enrolled without a prior start', async ({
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

    const enrolled = await enrolVoter({
      processInstanceId: instanceId,
      authUserId,
    });

    expect(isVoterEnrolled(enrolled)).toBe(true);
    await expect(
      enrolVoter({ processInstanceId: instanceId, authUserId }),
    ).resolves.toMatchObject({ enrolledAt: enrolled.enrolledAt });
  });

  it('given a district decision with linked districts, when the voter enrols before any address resolved, then the enrolment is refused', async ({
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

    await expect(
      enrolVoter({ processInstanceId: instanceId, authUserId }),
    ).rejects.toMatchObject({ name: 'ValidationError' });
    const row = await findVoterEnrolment({
      processInstanceId: instanceId,
      authUserId,
    });
    expect(isVoterEnrolled(row)).toBe(false);
  });

  it('given a district decision whose address already resolved inside a district, when the voter enrols in one step, then the row is enrolled with that district', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { instanceId, authUserId, seededBoundary } = await seedVotingDecision(
      testData,
      { boundary: true, withBoundaries: true, label: task.id, onTestFinished },
    );
    await resolveVoterAddress({
      processInstanceId: instanceId,
      authUserId,
      address: 'inside the district',
      geocode: geocodeTo([INSIDE]),
    });

    const enrolled = await enrolVoter({
      processInstanceId: instanceId,
      authUserId,
    });

    if (!seededBoundary) {
      throw new Error('No boundary seeded');
    }
    expect(isVoterEnrolled(enrolled)).toBe(true);
    expect(enrolled.taxonomyTermId).toBe(seededBoundary.taxonomyTermId);
  });

  it('given a decision with no enrolment rule, when the voter enrols in one step, then the request is refused', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
      status: ProcessStatus.PUBLISHED,
      processSchema: noEnrolmentSchema,
    });
    await testData.advancePhase({
      instanceId: setup.instance.instance.id,
      fromPhaseId: 'submission',
      toPhaseId: 'voting',
    });

    await expect(
      enrolVoter({
        processInstanceId: setup.instance.instance.id,
        authUserId: setup.user.id,
      }),
    ).rejects.toMatchObject({
      name: 'ValidationError',
      message: 'This decision has no enrolment step',
    });
  });

  it('given the decision has not reached its voting phase, when the voter enrols in one step, then the request is refused', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
      status: ProcessStatus.PUBLISHED,
      processSchema: enrolmentSchema(false),
    });

    await expect(
      enrolVoter({
        processInstanceId: setup.instance.instance.id,
        authUserId: setup.user.id,
      }),
    ).rejects.toMatchObject({
      name: 'ValidationError',
      message: 'Voting is not open for this decision',
    });
  });
});

describe.concurrent('pendingEnrolmentStep', () => {
  it('given a district decision with linked districts, when the caller passes another profile with none, then the passed profile decides the step', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const district = await seedVotingDecision(testData, {
      boundary: true,
      withBoundaries: true,
      label: task.id,
      onTestFinished,
    });
    const plain = await seedVotingDecision(testData, {
      boundary: false,
      withBoundaries: false,
      label: `plain ${task.id}`,
      onTestFinished,
    });
    const plainProfileId = plain.setup.instance.instance.profileId;
    if (!plainProfileId) {
      throw new Error('Instance has no profile');
    }

    await expect(
      pendingEnrolmentStep({
        processInstanceId: district.instanceId,
        taxonomyTermId: null,
        rule: { boundary: true },
      }),
    ).resolves.toBe('awaiting_address');
    await expect(
      pendingEnrolmentStep({
        processInstanceId: district.instanceId,
        taxonomyTermId: null,
        rule: { boundary: true },
        ownerProfileId: plainProfileId,
      }),
    ).resolves.toBe('awaiting_agree');
  });
});
