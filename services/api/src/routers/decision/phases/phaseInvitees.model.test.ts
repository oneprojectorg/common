import { decisionPermission } from '@op/common';
import { type PhaseRulesPreset, getPresetRules } from '@op/common/client';
import { db, inArray } from '@op/db/client';
import { profileUsers } from '@op/db/schema';
import { permission } from 'access-zones';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  loadMemberGrants,
  loadPendingDecisionInvites,
  setupInviteePhase,
} from '../../../test/helpers/phaseInviteeTestUtils';
import { createAuthenticatedCaller } from '../../../test/supabase-utils';

/** The phases of the decision under test, and the action each one grants. */
const PHASES = [
  { preset: 'voting', action: decisionPermission.VOTE },
  { preset: 'review', action: decisionPermission.REVIEW },
  { preset: 'submissions', action: decisionPermission.SUBMIT_PROPOSALS },
] as const satisfies readonly { preset: PhaseRulesPreset; action: number }[];
const PEOPLE_COUNT = 3;

const READ_ONLY = { profile: permission.READ, decisions: permission.READ };

/** Where a person stands with the decision, and the phases they are invited to. */
type PersonModel = {
  status: 'none' | 'invited' | 'joined';
  phases: Set<number>;
};

const person = fc.nat({ max: PEOPLE_COUNT - 1 });
const phase = fc.nat({ max: PHASES.length - 1 });
/**
 * Chooses among what the model holds when the command runs: the people with a
 * pending invite, or the places on the invite lists. A blind choice of person
 * and phase mostly names someone the command cannot apply to.
 */
const pick = fc.nat({ max: PEOPLE_COUNT * PHASES.length - 1 });
// Weighted toward adding and accepting: every other command needs someone on
// a list or with a pending invite.
const command = fc.oneof(
  {
    weight: 6,
    arbitrary: fc.record({ type: fc.constant('add' as const), person, phase }),
  },
  {
    weight: 2,
    arbitrary: fc.record({ type: fc.constant('remove' as const), pick }),
  },
  {
    weight: 3,
    arbitrary: fc.record({
      type: fc.constant('copy' as const),
      target: phase,
      source: phase,
    }),
  },
  {
    weight: 6,
    arbitrary: fc.record({ type: fc.constant('accept' as const), pick }),
  },
  {
    weight: 1,
    arbitrary: fc.record({ type: fc.constant('decline' as const), pick }),
  },
);
type Command = typeof command extends fc.Arbitrary<infer Value> ? Value : never;

/** Orders that run before the generated ones, every time. */
const PINNED_ORDERS: [Command[]][] = [
  // A person on one phase who accepts, then is added to a second.
  [
    [
      { type: 'add', person: 0, phase: 0 },
      { type: 'accept', pick: 0 },
      { type: 'add', person: 0, phase: 1 },
    ],
  ],
];

describe('phase invitees, against a model', () => {
  it(
    'keeps the invite lists, the decision invites and the grants in step after each of any adds, removes, copies, accepts and declines',
    { timeout: 300_000 },
    async ({ task, onTestFinished }) => {
      const {
        phase: firstPhase,
        adminCaller,
        decisionProfileId,
        trackProfileForCleanup,
        createAccount,
      } = await setupInviteePhase(task, onTestFinished, PHASES[0].preset);
      const phases = [firstPhase];
      for (const [index, { preset }] of PHASES.entries()) {
        if (index === 0) {
          continue;
        }
        const created = await adminCaller.decision.createPhase({
          instanceId: firstPhase.processInstanceId,
          name: preset,
          sortOrder: index,
          data: { rules: getPresetRules(preset) },
        });
        trackProfileForCleanup(created.profileId);
        phases.push(created);
      }
      const phaseAt = (index: number) => {
        const found = phases[index];
        if (!found) {
          throw new Error(`No phase ${index}`);
        }
        return found;
      };

      await fc.assert(
        fc.asyncProperty(
          fc.array(command, { minLength: 8, maxLength: 16 }),
          async (commands) => {
            // Empty invite lists and new people each run, so no run sees what
            // another left behind.
            await db.delete(profileUsers).where(
              inArray(
                profileUsers.profileId,
                phases.map(({ profileId }) => profileId),
              ),
            );
            const accounts = await Promise.all(
              Array.from({ length: PEOPLE_COUNT }, () => createAccount()),
            );
            const model: PersonModel[] = accounts.map(() => ({
              status: 'none',
              phases: new Set(),
            }));
            const at = (index: number) => {
              const account = accounts[index];
              const state = model[index];
              if (!account || !state) {
                throw new Error(`No person ${index}`);
              }
              return { account, state };
            };
            const loadInvite = async (email: string) => {
              const [invite] = await loadPendingDecisionInvites({
                decisionProfileId,
                email,
              });
              if (!invite) {
                throw new Error('Expected a pending decision invite');
              }
              return invite;
            };

            /** Runs the command on the decision and on the model. False when the model rules it out. */
            const run = async (step: Command): Promise<boolean> => {
              if (step.type === 'add') {
                const { account, state } = at(step.person);
                const added = await adminCaller.decision.addPhaseInvitee({
                  phaseId: phaseAt(step.phase).id,
                  email: account.email,
                });
                state.phases.add(step.phase);
                if (state.status === 'none') {
                  state.status = 'invited';
                }
                expect(added.status).toBe(state.status);
                return true;
              }

              if (step.type === 'remove') {
                const places = model.flatMap((state, index) =>
                  PHASES.flatMap((_, phaseIndex) =>
                    state.phases.has(phaseIndex) ? [{ index, phaseIndex }] : [],
                  ),
                );
                const place = places[step.pick % places.length];
                if (!place) {
                  return false;
                }
                const { account, state } = at(place.index);
                const phaseId = phaseAt(place.phaseIndex).id;
                const { items } = await adminCaller.decision.listPhaseInvitees({
                  phaseId,
                });
                const listed = items.find(
                  (item) => item.email === account.email,
                );
                if (!listed) {
                  throw new Error('Expected the person on the invite list');
                }
                await adminCaller.decision.removePhaseInvitee({
                  phaseId,
                  profileUserId: listed.profileUserId,
                });
                // Off the phase; the decision invite stays.
                state.phases.delete(place.phaseIndex);
                return true;
              }

              if (step.type === 'copy') {
                const missing = model.flatMap((state, index) =>
                  state.phases.has(step.source) &&
                  !state.phases.has(step.target)
                    ? [index]
                    : [],
                );
                const copied = await adminCaller.decision.copyPhaseInvitees({
                  phaseId: phaseAt(step.target).id,
                  sourcePhaseId: phaseAt(step.source).id,
                });
                for (const index of missing) {
                  at(index).state.phases.add(step.target);
                }
                expect(copied).toEqual({ addedCount: missing.length });
                return true;
              }

              const invited = model.flatMap(({ status }, index) =>
                status === 'invited' ? [index] : [],
              );
              const index = invited[step.pick % invited.length];
              if (index === undefined) {
                return false;
              }
              const { account, state } = at(index);
              const { id: inviteId } = await loadInvite(account.email);
              const caller = await createAuthenticatedCaller(account.email);
              if (step.type === 'accept') {
                await caller.profile.acceptInvite({ inviteId });
                state.status = 'joined';
                return true;
              }
              // Declining takes a person who never joined off every phase.
              await caller.profile.declineInvite({ inviteId });
              state.status = 'none';
              state.phases.clear();
              return true;
            };

            const emails = new Set(accounts.map((account) => account.email));
            /** Compares everything the decision stores and grants with the model. */
            const expectInStep = async () => {
              await Promise.all(
                PHASES.map(async ({ action }, phaseIndex) => {
                  const { id: phaseId, profileId } = phaseAt(phaseIndex);
                  const { items } =
                    await adminCaller.decision.listPhaseInvitees({ phaseId });
                  expect(
                    new Map(
                      items
                        .filter((item) => emails.has(item.email))
                        .map((item) => [item.email, item.status]),
                    ),
                  ).toEqual(
                    new Map(
                      accounts.flatMap((account, index) =>
                        at(index).state.phases.has(phaseIndex)
                          ? [[account.email, at(index).state.status]]
                          : [],
                      ),
                    ),
                  );

                  // On the phase, a person holds read and the action of the phase.
                  for (const [index, account] of accounts.entries()) {
                    const grants = await loadMemberGrants({
                      profileId,
                      authUserId: account.authUserId,
                    });
                    expect(
                      grants.map(({ roleCount, permissions }) => ({
                        roleCount,
                        permissions,
                      })),
                    ).toEqual(
                      at(index).state.phases.has(phaseIndex)
                        ? [
                            {
                              roleCount: 0,
                              permissions: {
                                decisions: permission.READ | action,
                              },
                            },
                          ]
                        : [],
                    );
                  }
                }),
              );

              await Promise.all(
                accounts.map(async (account, index) => {
                  const { status } = at(index).state;
                  // One read-only decision invite while invited, none otherwise.
                  expect(
                    (
                      await loadPendingDecisionInvites({
                        decisionProfileId,
                        email: account.email,
                      })
                    ).map(({ accessRoleId, metadata }) => ({
                      accessRoleId,
                      metadata,
                    })),
                  ).toEqual(
                    status === 'invited'
                      ? [
                          {
                            accessRoleId: null,
                            metadata: { permissions: READ_ONLY },
                          },
                        ]
                      : [],
                  );
                  // A member of the decision only after accepting, read-only.
                  expect(
                    (
                      await loadMemberGrants({
                        profileId: decisionProfileId,
                        authUserId: account.authUserId,
                      })
                    ).map(({ roleCount, permissions }) => ({
                      roleCount,
                      permissions,
                    })),
                  ).toEqual(
                    status === 'joined'
                      ? [{ roleCount: 0, permissions: READ_ONLY }]
                      : [],
                  );
                }),
              );
            };

            await expectInStep();
            for (const step of commands) {
              if (await run(step)) {
                await expectInStep();
              }
            }
          },
        ),
        { numRuns: 40, examples: PINNED_ORDERS },
      );
    },
  );
});
