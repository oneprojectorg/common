import { getAllowListUser } from '@op/common';
import {
  TestProfileUserDataManager,
  supabaseTestAdminClient,
} from '@op/common/testing';
import { describe, expect, it } from 'vitest';

import {
  accessTierGatingCell,
  describeAccessTierGating,
  expectFailsAccessTierGate,
  expectPassesAccessTierGate,
} from '../../test/helpers/gating';
import { createAuthenticatedCaller } from '../../test/supabase-utils';

describe.concurrent('account.syncEmailChange', () => {
  it('given an allow-listed user who changed their login email, when they sync it, then the allow list follows the new email', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const { authUserId, email: oldEmail } =
      await testData.createStandaloneUser();
    const newEmail = testData.reserveEmail();
    testData.trackAllowListEmail(newEmail);
    const caller = await createAuthenticatedCaller(oldEmail);

    const { error } = await supabaseTestAdminClient.auth.admin.updateUserById(
      authUserId,
      { email: newEmail, email_confirm: true },
    );
    expect(error).toBeNull();

    await caller.account.syncEmailChange();

    expect(await getAllowListUser({ email: newEmail })).toBeDefined();
    expect(await getAllowListUser({ email: oldEmail })).toBeUndefined();
  });
});

describeAccessTierGating('account.syncEmailChange', {
  noJwt: accessTierGatingCell('rejects no-JWT caller', async ({ callers }) => {
    const caller = await callers.noJwt();
    await expectFailsAccessTierGate(caller.account.syncEmailChange(), 'none');
  }),

  anonJwt: accessTierGatingCell(
    'rejects anon-JWT caller',
    async ({ callers }) => {
      const caller = await callers.anonJwt();
      await expectFailsAccessTierGate(caller.account.syncEmailChange(), 'anon');
    },
  ),

  userJwt: accessTierGatingCell(
    'admits user-JWT caller',
    async ({ callers }) => {
      const caller = await callers.userJwt();
      await expectPassesAccessTierGate(caller.account.syncEmailChange());
    },
  ),

  networkJwt: accessTierGatingCell(
    'admits network-JWT caller',
    async ({ callers }) => {
      const caller = await callers.networkJwt();
      await expectPassesAccessTierGate(caller.account.syncEmailChange());
    },
  ),
});
