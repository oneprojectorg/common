import { mockPosthogCapture } from '@op/common/testing/mocks/posthog';
import { db, eq } from '@op/db/client';
import { organizations, profiles } from '@op/db/schema';
import { describe, expect, it } from 'vitest';

import {
  accessTierGatingCell,
  describeAccessTierGating,
  expectFailsAccessTierGate,
  expectPassesAccessTierGate,
} from '../../test/helpers/gating';
import { createGatingCallers } from '../../test/helpers/gating/callers';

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
  it.for<{ source?: 'onboarding' | 'create_menu' }>([
    { source: 'create_menu' },
    // Clients built before the field existed send no source.
    { source: undefined },
  ])(
    'reports organisation setup complete with source $source',
    async ({ source }, { onTestFinished }) => {
      const caller = await createGatingCallers(onTestFinished).networkJwt();
      const account = await caller.account.getMyAccount();
      if (!account) {
        throw new Error('Expected the caller to have an account');
      }

      const organization = await caller.organization.create({
        ...input,
        orgType: 'other',
        source,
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

      expect(mockPosthogCapture).toHaveBeenCalledWith({
        distinctId: account.authUserId,
        event: 'organisation_setup_complete',
        properties: { organization_id: organization.id, source },
      });
    },
  );
});
