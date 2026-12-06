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
const command = fc.oneof(
  fc.record({ type: fc.constant('add' as const), person, phase }),
  fc.record({ type: fc.constant('remove' as const), person, phase }),
  fc.record({
    type: fc.constant('copy' as const),
    target: phase,
    source: phase,
  }),
  fc.record({ type: fc.constant('accept' as const), person }),
  fc.record({ type: fc.constant('decline' as const), person }),
);

describe('phase invitees, against a model', () => {
  it(
    'keeps the invite lists, the decision invites and the grants in step with any order of adding, removing, copying, accepting and declining',
    { timeout: 180_000 },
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
          fc.array(command, { maxLength: 10 }),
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
            const invite = (index: number) => {
              const { state } = at(index);
              if (state.status === 'none') {
                state.status = 'invited';
              }
            };

            for (const step of commands) {
              if (step.type === 'add') {
                const { account, state } = at(step.person);
                const added = await adminCaller.decision.addPhaseInvitee({
                  phaseId: phaseAt(step.phase).id,
                  email: account.email,
                });
                state.phases.add(step.phase);
                invite(step.person);
                expect(added.status).toBe(state.status);
              }

              if (step.type === 'remove') {
                const { account, state } = at(step.person);
                if (!state.phases.has(step.phase)) {
                  continue;
                }
                const phaseId = phaseAt(step.phase).id;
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
                state.phases.delete(step.phase);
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
              }

              if (step.type === 'accept' || step.type === 'decline') {
                const { account, state } = at(step.person);
                if (state.status !== 'invited') {
                  continue;
                }
                const { id: inviteId } = await loadInvite(account.email);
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
              }
            }

            const emails = new Set(accounts.map((account) => account.email));
            for (const [phaseIndex, { action }] of PHASES.entries()) {
              const { id: phaseId, profileId } = phaseAt(phaseIndex);
              const { items } = await adminCaller.decision.listPhaseInvitees({
                phaseId,
              });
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
                          permissions: { decisions: permission.READ | action },
                        },
                      ]
                    : [],
                );
              }
            }

            for (const [index, account] of accounts.entries()) {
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
            }
          },
        ),
        { numRuns: 25 },
      );
    },
  );
});
