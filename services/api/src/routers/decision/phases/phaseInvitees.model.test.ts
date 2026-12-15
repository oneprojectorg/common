import {
  decisionPermission,
  getProfileAccessRoles,
  getProfileIdsWithDecisionPermission,
  revertPhase,
} from '@op/common';
import type { PhaseRulesPreset } from '@op/common/client';
import { db, inArray } from '@op/db/client';
import { ProcessStatus, profileInvites, profileUsers } from '@op/db/schema';
import { checkPermission, permission } from 'access-zones';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  listAllPhasePeople,
  loadMemberGrants,
  loadPendingDecisionInvite,
  loadPendingDecisionInvites,
  setupInviteePhase,
} from '../../../test/helpers/phaseInviteeTestUtils';
import { loadPhaseRows } from '../../../test/helpers/phaseTestUtils';
import { createAuthenticatedCaller } from '../../../test/supabase-utils';

/** The action an invitee of a phase holds under each preset of rules. */
const ACTION_OF = {
  voting: decisionPermission.VOTE,
  review: decisionPermission.REVIEW,
  submissions: decisionPermission.SUBMIT_PROPOSALS,
  develop: decisionPermission.DEVELOP_PROPOSALS,
  results: 0,
} as const satisfies Record<PhaseRulesPreset, number>;
/** The rules of each phase. */
const PHASES = [
  'voting',
  'review',
  'submissions',
] as const satisfies readonly PhaseRulesPreset[];
const PEOPLE_COUNT = 3;

const ACTIONS: number[] = Object.values(ACTION_OF).filter((bit) => bit !== 0);

const READ_ONLY = { profile: permission.READ, decisions: permission.READ };

type PersonModel = {
  /** `none`: no invite to the decision, so a list shows the person as added. */
  status: 'none' | 'invited' | 'joined';
  phases: Set<number>;
  /** The phases that hold a place for the person: added before they had an account. */
  waiting: Set<number>;
};

type Person = {
  email: string;
  authUserId?: string;
  userProfileId?: string;
  signUp?: () => Promise<{ authUserId: string; userProfileId: string }>;
};

const listedStatus = (status: PersonModel['status']) =>
  status === 'none' ? 'added' : status;

const person = fc.nat({ max: PEOPLE_COUNT - 1 });
const phase = fc.nat({ max: PHASES.length - 1 });
/** Chooses among the people or places the model holds when the command runs. */
const pick = fc.nat({ max: PEOPLE_COUNT * PHASES.length - 1 });
// Weighted so a person who joined is on the current phase's list in over half the runs.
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
    weight: 5,
    arbitrary: fc.record({ type: fc.constant('send' as const), phase }),
  },
  {
    weight: 6,
    arbitrary: fc.record({ type: fc.constant('accept' as const), pick }),
  },
  {
    weight: 1,
    arbitrary: fc.record({ type: fc.constant('decline' as const), pick }),
  },
  {
    weight: 2,
    arbitrary: fc.record({ type: fc.constant('advance' as const) }),
  },
  { weight: 1, arbitrary: fc.record({ type: fc.constant('revert' as const) }) },
  {
    weight: 3,
    arbitrary: fc.record({
      type: fc.constant('setInviteOnly' as const),
      phase,
      inviteOnly: fc.boolean(),
    }),
  },
  {
    weight: 3,
    arbitrary: fc.record({
      type: fc.constant('removeFromDecision' as const),
      pick,
    }),
  },
);
type Command = typeof command extends fc.Arbitrary<infer Value> ? Value : never;

/** Orders that run before the generated ones, every time. */
const PINNED_ORDERS: [Command[]][] = [
  // Regression: an invitee who joined could not use the action of the current phase.
  [
    [
      { type: 'add', person: 0, phase: 0 },
      { type: 'send', phase: 0 },
      { type: 'accept', pick: 0 },
    ],
  ],
  // The same on a later phase, with its invite-only flag written after.
  [
    [
      { type: 'add', person: 0, phase: 1 },
      { type: 'send', phase: 1 },
      { type: 'accept', pick: 0 },
      { type: 'advance' },
      { type: 'setInviteOnly', phase: 1, inviteOnly: true },
    ],
  ],
  // A person who joined holds the action of an open current phase off its
  // list, and loses it when the phase is invite-only again.
  [
    [
      { type: 'add', person: 0, phase: 0 },
      { type: 'send', phase: 0 },
      { type: 'accept', pick: 0 },
      { type: 'advance' },
      { type: 'setInviteOnly', phase: 1, inviteOnly: false },
      { type: 'setInviteOnly', phase: 1, inviteOnly: true },
    ],
  ],
  // A person removed from the decision comes back with what they are given
  // again, and nothing they held before.
  [
    [
      { type: 'add', person: 0, phase: 0 },
      { type: 'add', person: 0, phase: 1 },
      { type: 'send', phase: 1 },
      { type: 'accept', pick: 0 },
      { type: 'removeFromDecision', pick: 0 },
      { type: 'add', person: 0, phase: 0 },
      { type: 'send', phase: 0 },
      { type: 'accept', pick: 0 },
      { type: 'advance' },
    ],
  ],
];

describe('phase invitees, against a model', () => {
  it(
    'keeps lists, invites, grants, held actions and holder lists in step under any order of commands',
    { timeout: 300_000 },
    async ({ task, onTestFinished }) => {
      const {
        phase: firstPhase,
        adminCaller,
        decisionProfileId,
        addPhase,
        createAccount,
        createNewcomer,
        createMemberEmail,
      } = await setupInviteePhase(task, onTestFinished, PHASES[0]);
      const phases = [firstPhase];
      for (const [offset, preset] of PHASES.slice(1).entries()) {
        phases.push(await addPhase(preset, offset + 1));
      }
      const phaseAt = (index: number) => {
        const found = phases[index];
        if (!found) {
          throw new Error(`No phase ${index}`);
        }
        return found;
      };
      const actionAt = (index: number) => {
        const preset = PHASES[index];
        if (!preset) {
          throw new Error(`No phase ${index}`);
        }
        return ACTION_OF[preset];
      };

      // Published, so the process moves through its phases as it does live.
      // Closed, so access comes only from the invites and roles under test.
      const instanceId = firstPhase.processInstanceId;
      await adminCaller.decision.updateDecisionInstance({
        instanceId,
        status: ProcessStatus.PUBLISHED,
        config: { isPrivate: true },
      });
      const stateIds = (await loadPhaseRows(instanceId)).map(
        (row) => row.data.phaseId ?? row.slug,
      );
      const loadCurrent = async () => {
        const instance = await db.query.processInstances.findFirst({
          where: { id: instanceId },
          columns: { currentStateId: true },
        });
        return stateIds.indexOf(instance?.currentStateId ?? '');
      };
      /** The decisions bits among `bits` the person may use on the decision, as every assert reads them. */
      const loadHeldBits = async (authUserId: string, bits: number[]) => {
        const roles = await getProfileAccessRoles({
          user: { id: authUserId },
          profileId: decisionProfileId,
        });
        return bits.filter((bit) => checkPermission({ decisions: bit }, roles));
      };

      // A member through the Member role, on no invite list.
      const memberEmail = await createMemberEmail();
      const member = await db.query.users.findFirst({
        where: { email: memberEmail },
        columns: { authUserId: true, profileId: true },
      });
      if (!member?.profileId) {
        throw new Error('Fixture member not found');
      }
      const memberProfileId = member.profileId;
      const memberBits = await loadHeldBits(member.authUserId, ACTIONS);
      expect(memberBits).toEqual(
        expect.arrayContaining([
          decisionPermission.VOTE,
          decisionPermission.SUBMIT_PROPOSALS,
        ]),
      );
      expect(memberBits).not.toContain(decisionPermission.REVIEW);

      /** The phases whose invite-only flag is false. A phase with no flag is invite-only. */
      const open = new Set<number>();

      await fc.assert(
        fc.asyncProperty(
          fc.array(command, { minLength: 12, maxLength: 24 }),
          async (commands) => {
            // Empty invite lists, new people, the first phase and the first
            // rules each run, so no run sees what another left behind.
            const phaseProfileIds = phases.map(({ profileId }) => profileId);
            await db
              .delete(profileUsers)
              .where(inArray(profileUsers.profileId, phaseProfileIds));
            await db
              .delete(profileInvites)
              .where(inArray(profileInvites.profileId, phaseProfileIds));
            while ((await loadCurrent()) > 0) {
              await revertPhase({ instanceId });
            }
            for (const phaseIndex of open) {
              await adminCaller.decision.updatePhase({
                phaseId: phaseAt(phaseIndex).id,
                data: { inviteOnly: true },
              });
            }
            open.clear();
            // The last person has no account until they answer the invite.
            const accounts: Person[] = [
              ...(await Promise.all(
                Array.from({ length: PEOPLE_COUNT - 1 }, () => createAccount()),
              )),
              createNewcomer(),
            ];
            let current = 0;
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
                expect(added.status).toBe(listedStatus(state.status));
                return true;
              }

              if (step.type === 'send') {
                const unsent = model.filter(
                  (state) =>
                    state.status === 'none' && state.phases.has(step.phase),
                );
                const sent = await adminCaller.decision.sendPhaseInvites({
                  phaseId: phaseAt(step.phase).id,
                });
                for (const state of unsent) {
                  state.status = 'invited';
                }
                expect(sent).toEqual({ invitedCount: unsent.length });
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

              if (step.type === 'accept' || step.type === 'decline') {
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
                  const signedUp = await account.signUp();
                  account.authUserId = signedUp.authUserId;
                  account.userProfileId = signedUp.userProfileId;
                }
                const caller = await createAuthenticatedCaller(account.email);
                if (step.type === 'accept') {
                  await caller.profile.acceptInvite({ inviteId });
                  state.status = 'joined';
                } else {
                  // Declining takes a person who never joined off every phase.
                  await caller.profile.declineInvite({ inviteId });
                  state.status = 'none';
                  state.phases.clear();
                }
                // Joining turns every place that waited into a membership.
                state.waiting.clear();
                return true;
              }

              if (step.type === 'advance') {
                if (current === PHASES.length - 1) {
                  return false;
                }
                await adminCaller.decision.transitionFromPhase({ instanceId });
                current += 1;
                return true;
              }

              if (step.type === 'revert') {
                if (current === 0) {
                  return false;
                }
                await revertPhase({ instanceId });
                current -= 1;
                return true;
              }

              if (step.type === 'removeFromDecision') {
                const joined = model.flatMap(({ status }, index) =>
                  status === 'joined' ? [index] : [],
                );
                const index = joined[step.pick % joined.length];
                if (index === undefined) {
                  return false;
                }
                const { account, state } = at(index);
                if (!account.authUserId) {
                  throw new Error('A person who joined has an account');
                }
                const [membership] = await loadMemberGrants({
                  profileId: decisionProfileId,
                  authUserId: account.authUserId,
                });
                if (!membership) {
                  throw new Error('Expected a membership of the decision');
                }
                await adminCaller.profile.removeUser({
                  profileUserId: membership.profileUserId,
                });
                // Off the decision, a person is on no phase of it. They come
                // back as anybody does: added to a phase, then accepting.
                state.status = 'none';
                state.phases.clear();
                state.waiting.clear();
                return true;
              }

              await adminCaller.decision.updatePhase({
                phaseId: phaseAt(step.phase).id,
                data: { inviteOnly: step.inviteOnly },
              });
              if (step.inviteOnly) {
                open.delete(step.phase);
              } else {
                open.add(step.phase);
              }
              return true;
            };

            // An invite stores its email in lower case.
            const emailOf = (account: Person) => account.email.toLowerCase();
            const emails = new Set(accounts.map(emailOf));
            const expectInStep = async () => {
              expect(await loadCurrent()).toBe(current);

              await Promise.all(
                PHASES.map(async (_, phaseIndex) => {
                  const { id: phaseId, profileId } = phaseAt(phaseIndex);
                  const items = await listAllPhasePeople(adminCaller, {
                    phaseId,
                  });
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
                          ? [
                              [
                                emailOf(account),
                                listedStatus(at(index).state.status),
                              ],
                            ]
                          : [],
                      ),
                    ),
                  );

                  // On the phase, a person holds read and the action its rules turn on.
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
                                decisions:
                                  permission.READ | actionAt(phaseIndex),
                              },
                            },
                          ]
                        : [],
                    );
                  }
                }),
              );

              /** The actions each person with an account may use, by their own profile. */
              const heldActions = new Map<string, number[]>();
              await Promise.all(
                accounts.map(async (account, index) => {
                  const { status, phases: invitedTo } = at(index).state;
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
                  const { authUserId, userProfileId } = account;
                  if (!authUserId || !userProfileId) {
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
                  // Once joined, a person may read, and may do the action of the
                  // current phase when it is open or they are on its invite list.
                  // Nothing else.
                  const held = await loadHeldBits(authUserId, [
                    permission.READ,
                    ...ACTIONS,
                  ]);
                  const currentAction = actionAt(current);
                  expect(held).toEqual(
                    status === 'joined'
                      ? [
                          permission.READ,
                          ...(open.has(current) || invitedTo.has(current)
                            ? [currentAction]
                            : []),
                        ]
                      : [],
                  );
                  heldActions.set(
                    userProfileId,
                    held.filter((bit) => bit !== permission.READ),
                  );
                }),
              );
              // A member keeps what their role gives. An open current phase adds its action.
              const memberHeld = await loadHeldBits(member.authUserId, ACTIONS);
              expect(memberHeld).toEqual(
                ACTIONS.filter(
                  (action) =>
                    memberBits.includes(action) ||
                    (open.has(current) && action === actionAt(current)),
                ),
              );
              heldActions.set(memberProfileId, memberHeld);

              // The list of who holds an action names the people the assert
              // lets through, and no others.
              await Promise.all(
                ACTIONS.map(async (action) => {
                  const listed = await getProfileIdsWithDecisionPermission({
                    decisionProfileId,
                    permission: action,
                  });
                  expect(
                    new Set(listed.filter((id) => heldActions.has(id))),
                  ).toEqual(
                    new Set(
                      [...heldActions].flatMap(([id, held]) =>
                        held.includes(action) ? [id] : [],
                      ),
                    ),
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
