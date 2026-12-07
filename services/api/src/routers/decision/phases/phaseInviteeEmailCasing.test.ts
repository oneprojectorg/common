import { and, db, eq, sql } from '@op/db/client';
import { profileInvites } from '@op/db/schema';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  loadMemberGrants,
  setupInviteePhase,
} from '../../../test/helpers/phaseInviteeTestUtils';

/** Which letters are upper case; repeats along the address. */
const casing = fc.array(fc.boolean(), { minLength: 1, maxLength: 12 });

const withCasing = (email: string, isUpper: boolean[]) =>
  [...email]
    .map((letter, index) =>
      isUpper[index % isUpper.length]
        ? letter.toUpperCase()
        : letter.toLowerCase(),
    )
    .join('');

describe('phase invitees, by any casing of the address', () => {
  it(
    'holds one row for a person added twice, and removes them, whatever the casing of each call',
    { timeout: 120_000 },
    async ({ task, onTestFinished }) => {
      const { phase, adminCaller, createAccount, createNewcomer } =
        await setupInviteePhase(task, onTestFinished);

      await fc.assert(
        fc.asyncProperty(
          fc.boolean(),
          casing,
          casing,
          casing,
          async (hasAccount, firstAdd, secondAdd, remove) => {
            const person: { email: string; authUserId?: string } = hasAccount
              ? await createAccount()
              : createNewcomer();
            const email = person.email.toLowerCase();
            // Compared in lower case, so a second row in another casing counts.
            const countRows = async () => {
              const [members, held] = await Promise.all([
                person.authUserId
                  ? loadMemberGrants({
                      profileId: phase.profileId,
                      authUserId: person.authUserId,
                    })
                  : [],
                db
                  .select({ id: profileInvites.id })
                  .from(profileInvites)
                  .where(
                    and(
                      eq(profileInvites.profileId, phase.profileId),
                      eq(sql`lower(${profileInvites.email})`, email),
                    ),
                  ),
              ]);
              return members.length + held.length;
            };
            const listed = async () =>
              (
                await adminCaller.decision.listPhaseInvitees({
                  phaseId: phase.id,
                })
              ).items.filter(
                (invitee) => invitee.email.toLowerCase() === email,
              );

            for (const isUpper of [firstAdd, secondAdd]) {
              await adminCaller.decision.addPhaseInvitee({
                phaseId: phase.id,
                email: withCasing(person.email, isUpper),
              });
              expect(await countRows()).toBe(1);
              expect(await listed()).toHaveLength(1);
            }

            await adminCaller.decision.removePhaseInvitee({
              phaseId: phase.id,
              email: withCasing(person.email, remove),
            });
            expect(await countRows()).toBe(0);
            expect(await listed()).toEqual([]);
          },
        ),
        {
          // Three calls a run; a casing bug shows as soon as two calls differ.
          numRuns: 16,
          examples: [
            [true, [false], [true], [false]],
            [false, [false], [true], [false]],
            [true, [true], [false], [true]],
            [false, [true], [false], [true]],
          ],
        },
      );
    },
  );
});
