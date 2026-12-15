import { db } from '@op/db/client';
import { logger } from '@op/logging';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { setProfileUserPermissions } from '../access/setProfileUserPermissions';
import { grantInviteAccess } from './grantInviteAccess';

vi.mock('@op/db/client', () => ({ db: {} }));
vi.mock('@op/db/schema', () => ({ profileUserToAccessRoles: {} }));
vi.mock('@op/logging', () => ({ logger: { warn: vi.fn() } }));
vi.mock('../access/setProfileUserPermissions', () => ({
  setProfileUserPermissions: vi.fn(),
}));

describe('grantInviteAccess, for an invite without a role', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('grants the stored permissions', async () => {
    await grantInviteAccess({
      tx: db,
      profileUserId: 'profile-user-1',
      invite: {
        accessRoleId: null,
        metadata: { permissions: { decisions: 2 } },
      },
    });

    expect(setProfileUserPermissions).toHaveBeenCalledWith({
      tx: db,
      profileUserId: 'profile-user-1',
      permissions: { decisions: 2 },
    });
  });

  it('grants nothing and warns when the stored permissions are not bitfields', async () => {
    await grantInviteAccess({
      tx: db,
      profileUserId: 'profile-user-1',
      invite: {
        accessRoleId: null,
        metadata: { permissions: { decisions: -1 } },
      },
    });

    expect(setProfileUserPermissions).not.toHaveBeenCalled();
    expect(logger.warn).toHaveBeenCalledTimes(1);
  });
});
