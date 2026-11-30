import { trackOrganizationSetupComplete } from '@op/analytics';
import { db, eq } from '@op/db/client';
import { organizations, profiles } from '@op/db/schema';
import { describe, expect, it, vi } from 'vitest';

import {
  accessTierGatingCell,
  describeAccessTierGating,
  expectFailsAccessTierGate,
  expectPassesAccessTierGate,
} from '../../test/helpers/gating';
import { createGatingCallers } from '../../test/helpers/gating/callers';

vi.mock('@op/analytics', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@op/analytics')>()),
  trackOrganizationSetupComplete: vi.fn().mockResolvedValue(undefined),
}));

const input = { website: 'https://example.com', orgType: 'x', bio: 'x' };

describeAccessTierGating('organization.create', {
  noJwt: accessTierGatingCell('rejects no-JWT caller', async ({ callers }) => {
    const caller = await callers.noJwt();
    await expectFailsAccessTierGate(caller.organization.create(input), 'none');
  }),

  anonJwt: accessTierGatingCell(
    'rejects anon-JWT caller',
    async ({ callers }) => {
      const caller = await callers.anonJwt();
      await expectFailsAccessTierGate(
        caller.organization.create(input),
        'anon',
      );
    },
  ),

  userJwt: accessTierGatingCell(
    'rejects user-JWT caller',
    async ({ callers }) => {
      const caller = await callers.userJwt();
      await expectFailsAccessTierGate(
        caller.organization.create(input),
        'user',
      );
    },
  ),

  networkJwt: accessTierGatingCell(
    'admits network-JWT caller',
    async ({ callers }) => {
      const caller = await callers.networkJwt();
      await expectPassesAccessTierGate(caller.organization.create(input));
    },
  ),
});

describe('organization.create', () => {
  it('reports organisation setup complete for the new organization', async ({
    onTestFinished,
  }) => {
    const caller = await createGatingCallers(onTestFinished).networkJwt();
    const account = await caller.account.getMyAccount();
    if (!account) {
      throw new Error('Expected the caller to have an account');
    }

    const organization = await caller.organization.create({
      ...input,
      orgType: 'other',
    });
    onTestFinished(async () => {
      const [createdOrganization] = await db
        .select({ profileId: organizations.profileId })
        .from(organizations)
        .where(eq(organizations.id, organization.id));
      if (createdOrganization) {
        // Deleting the profile cascades to the organization.
        await db
          .delete(profiles)
          .where(eq(profiles.id, createdOrganization.profileId));
      }
    });

    expect(trackOrganizationSetupComplete).toHaveBeenCalledWith(
      account.authUserId,
      organization.id,
    );
  });
});
