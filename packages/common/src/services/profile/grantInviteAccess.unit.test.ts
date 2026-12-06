import { db } from '@op/db/client';
import { logger } from '@op/logging';
import fc from 'fast-check';
import { describe, expect, it, vi } from 'vitest';

import { profileUserPermissionsSchema } from '../access/schemas/profileUserPermissions';
import { setProfileUserPermissions } from '../access/setProfileUserPermissions';
import { grantInviteAccess } from './grantInviteAccess';

const { insertRole } = vi.hoisted(() => ({ insertRole: vi.fn() }));

vi.mock('@op/db/client', () => ({
  db: { insert: () => ({ values: insertRole }) },
}));
vi.mock('@op/db/schema', () => ({ profileUserToAccessRoles: {} }));
vi.mock('@op/logging', () => ({ logger: { warn: vi.fn() } }));
vi.mock('../access/setProfileUserPermissions', () => ({
  setProfileUserPermissions: vi.fn(),
}));

const PROFILE_USER_ID = 'profile-user-1';

// Stored JSON: nothing holds the values to bitfields.
const storedPermissions = fc.dictionary(
  fc.string({ minLength: 1 }),
  fc.oneof(fc.nat(), fc.integer(), fc.double()),
);
const invite = fc.record({
  accessRoleId: fc.option(fc.uuid(), { nil: null }),
  metadata: fc.option(
    fc.record({ permissions: storedPermissions }, { requiredKeys: [] }),
    { nil: null },
  ),
});

describe('grantInviteAccess', () => {
  it('grants the role of the invite, or else its permissions when they are bitfields, and never both', async () => {
    await fc.assert(
      fc.asyncProperty(invite, async (generatedInvite) => {
        vi.clearAllMocks();

        await grantInviteAccess({
          tx: db,
          profileUserId: PROFILE_USER_ID,
          invite: generatedInvite,
        });

        const { accessRoleId, metadata } = generatedInvite;
        const permissions = metadata?.permissions;
        const parsed = profileUserPermissionsSchema.safeParse(permissions);
        const grantsPermissions =
          accessRoleId === null && permissions !== undefined && parsed.success;

        expect(insertRole.mock.calls).toEqual(
          accessRoleId === null
            ? []
            : [[{ profileUserId: PROFILE_USER_ID, accessRoleId }]],
        );
        expect(vi.mocked(setProfileUserPermissions).mock.calls).toEqual(
          grantsPermissions
            ? [
                [
                  {
                    tx: db,
                    profileUserId: PROFILE_USER_ID,
                    // As parsed: Zod drops a `__proto__` key.
                    permissions: parsed.data,
                  },
                ],
              ]
            : [],
        );
        // Stored permissions that are not bitfields grant nothing, with a warning.
        expect(logger.warn).toHaveBeenCalledTimes(
          accessRoleId === null && permissions !== undefined && !parsed.success
            ? 1
            : 0,
        );
      }),
    );
  });
});
