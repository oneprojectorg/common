import { decisionPermission } from '@op/common';
import type { PhaseRulesPreset } from '@op/common/client';
import { db, inArray } from '@op/db/client';
import { profileInvites, profileUsers } from '@op/db/schema';
import { permission } from 'access-zones';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  loadMemberGrants,
  loadPendingDecisionInvite,
  loadPendingDecisionInvites,
  setupInviteePhase,
} from '../../../test/helpers/phaseInviteeTestUtils';
import { createAuthenticatedCaller } from '../../../test/supabase-utils';

const PHASES = [
  { preset: 'voting', action: decisionPermission.VOTE },
  { preset: 'review', action: decisionPermission.REVIEW },
  { preset: 'submissions', action: decisionPermission.SUBMIT_PROPOSALS },
] as const satisfies readonly { preset: PhaseRulesPreset; action: number }[];
const PEOPLE_COUNT = 3;

const READ_ONLY = { profile: permission.READ, decisions: permission.READ };

type PersonModel = {
  status: 'none' | 'invited' | 'joined';
  phases: Set<number>;
  /** The phases that hold a place for the person: added before they had an account. */
  waiting: Set<number>;
};

type Person = {
  email: string;
  authUserId?: string;
  signUp?: () => Promise<{ authUserId: string }>;
};

const person = fc.nat({ max: PEOPLE_COUNT - 1 });
const phase = fc.nat({ max: PHASES.length - 1 });
/** Chooses among the people or places the model holds when the command runs. */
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
        addPhase,
        createAccount,
        createNewcomer,
      } = await setupInviteePhase(task, onTestFinished, PHASES[0].preset);
      const phases = [firstPhase];
      for (const [offset, { preset }] of PHASES.slice(1).entries()) {
        phases.push(await addPhase(preset, offset + 1));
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
            const phaseProfileIds = phases.map(({ profileId }) => profileId);
            await db
              .delete(profileUsers)
              .where(inArray(profileUsers.profileId, phaseProfileIds));
            await db
              .delete(profileInvites)
              .where(inArray(profileInvites.profileId, phaseProfileIds));
            // The last person has no account until they answer the invite.
            const accounts: Person[] = [
              ...(await Promise.all(
                Array.from({ length: PEOPLE_COUNT - 1 }, () => createAccount()),
              )),
              createNewcomer(),
            ];
            const model: PersonModel[] = accounts.map(() => ({
              status: 'none',
              phases: new Set(),
              waiting: new Set(),
            }));
            /** A place added for an account is a membership; without one it waits. */
            const place = (index: number, phaseIndex: number) => {
              const { account, state } = at(index);
              state.phases.add(phaseIndex);
              if (account.authUserId) {
                state.waiting.delete(phaseIndex);
              } else {
                state.waiting.add(phaseIndex);
              }
            };
            const at = (index: number) => {
              const account = accounts[index];
              const state = model[index];
              if (!account || !state) {
                throw new Error(`No person ${index}`);
              }
              return { account, state };
            };
            /** False when the model rules the command out. */
            const run = async (step: Command): Promise<boolean> => {
              if (step.type === 'add') {
                const { account, state } = at(step.person);
                const added = await adminCaller.decision.addPhaseInvitee({
                  phaseId: phaseAt(step.phase).id,
                  email: account.email,
                });
                place(step.person, step.phase);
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
                const taken = places[step.pick % places.length];
                if (!taken) {
                  return false;
                }
                const { account, state } = at(taken.index);
                await adminCaller.decision.removePhaseInvitee({
                  phaseId: phaseAt(taken.phaseIndex).id,
                  email: account.email,
                });
                state.phases.delete(taken.phaseIndex);
                state.waiting.delete(taken.phaseIndex);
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
                  place(index, step.target);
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
              const { id: inviteId } = await loadPendingDecisionInvite({
                decisionProfileId,
                email: account.email,
              });
              if (account.signUp && !account.authUserId) {
                account.authUserId = (await account.signUp()).authUserId;
              }
              const caller = await createAuthenticatedCaller(account.email);
              if (step.type === 'accept') {
                await caller.profile.acceptInvite({ inviteId });
                state.status = 'joined';
                // Joining turns every place that waited into a membership.
                state.waiting.clear();
                return true;
              }
              // Declining takes a person who never joined off every phase.
              await caller.profile.declineInvite({ inviteId });
              state.status = 'none';
              state.phases.clear();
              state.waiting.clear();
              return true;
            };

            // An invite stores its email in lower case.
            const emailOf = (account: Person) => account.email.toLowerCase();
            const emails = new Set(accounts.map(emailOf));
            const expectInStep = async () => {
              await Promise.all(
                PHASES.map(async ({ action }, phaseIndex) => {
                  const { id: phaseId, profileId } = phaseAt(phaseIndex);
                  const { items } =
                    await adminCaller.decision.listPhaseInvitees({ phaseId });
                  expect(
                    new Map(
                      items
                        .filter((item) => emails.has(item.email.toLowerCase()))
                        .map((item) => [item.email.toLowerCase(), item.status]),
                    ),
                  ).toEqual(
                    new Map(
                      accounts.flatMap((account, index) =>
                        at(index).state.phases.has(phaseIndex)
                          ? [[emailOf(account), at(index).state.status]]
                          : [],
                      ),
                    ),
                  );

                  // On the phase, a person holds read and the action of the phase.
                  for (const [index, { authUserId }] of accounts.entries()) {
                    if (!authUserId) {
                      continue;
                    }
                    const { phases: on, waiting } = at(index).state;
                    const grants = await loadMemberGrants({
                      profileId,
                      authUserId,
                    });
                    expect(
                      grants.map(({ roleCount, permissions }) => ({
                        roleCount,
                        permissions,
                      })),
                    ).toEqual(
                      on.has(phaseIndex) && !waiting.has(phaseIndex)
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
                  const { authUserId } = account;
                  if (!authUserId) {
                    return;
                  }
                  // A member of the decision only after accepting, read-only.
                  expect(
                    (
                      await loadMemberGrants({
                        profileId: decisionProfileId,
                        authUserId,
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
        // A run takes about half a second, so 40 keep the test near 20 s.
        { numRuns: 40, examples: PINNED_ORDERS },
      );
    },
  );
});
