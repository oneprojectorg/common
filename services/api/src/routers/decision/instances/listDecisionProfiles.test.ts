import { TestDecisionsDataManager } from '@op/common/testing';
import { ProcessStatus, ProposalStatus } from '@op/db/schema';
import { describe, expect, it } from 'vitest';

import { appRouter } from '../..';
import {
  accessTierGatingCell,
  describeDecisionAccessTierGating,
  expectFailsAccessTierGate,
} from '../../../test/helpers/gating/decision';
import { createWizardDraft } from '../../../test/helpers/wizardDraftTestUtils';
import {
  createIsolatedSession,
  createTestContextWithSession,
} from '../../../test/supabase-utils';
import { createCallerFactory } from '../../../trpcFactory';

const createCaller = createCallerFactory(appRouter);

// Helper function to create authenticated caller
async function createAuthenticatedCaller(email: string) {
  const { session } = await createIsolatedSession(email);
  return createCaller(await createTestContextWithSession(session));
}

describe.concurrent('listDecisionProfiles', () => {
  it('should list decision profiles with their process instances', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    // Create setup with 2 instances
    const setup = await testData.createDecisionSetup({
      instanceCount: 2,
      grantAccess: true,
    });

    // Call the API with fresh session
    const caller = await createAuthenticatedCaller(setup.userEmail);

    const result = await caller.decision.listDecisionProfiles({
      limit: 10,
      ownerProfileId: setup.organization.profileId,
    });

    expect(result.items).toHaveLength(2);
    expect(result.next).toBeNull();

    // Verify profiles have process instance data
    result.items.forEach((profile) => {
      expect(profile.type).toBe('decision');
      expect(profile.processInstance).toBeDefined();
      expect(profile.processInstance.status).toBe('draft');
      expect(profile.processInstance.proposalCount).toBe(0);
      expect(profile.processInstance.participantCount).toBe(0);
    });
  });

  it('should filter by status', async ({ task, onTestFinished }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });

    // Create another published instance
    const publishedInstance = await testData.createInstanceForProcess({
      process: setup.process,
      user: setup.user,
      name: 'Published Process',
      budget: 100000,
      status: ProcessStatus.PUBLISHED,
    });

    await testData.grantProfileAccess(
      publishedInstance.profileId,
      setup.user.id,
      setup.userEmail,
    );

    const caller = await createAuthenticatedCaller(setup.userEmail);

    const result = await caller.decision.listDecisionProfiles({
      limit: 10,
      status: [ProcessStatus.PUBLISHED],
      ownerProfileId: setup.organization.profileId,
    });

    expect(result.items).toHaveLength(1);
    expect(result.items[0]?.processInstance.status).toBe('published');
  });

  it('should filter by owner', async ({ task, onTestFinished }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    // Create Org A
    const setup = await testData.createDecisionSetup({
      instanceCount: 2,
      grantAccess: true,
    });

    // Create Org B
    const otherSetup = await testData.createDecisionSetup({
      instanceCount: 0,
    });

    // Create 3 instances owned by Org B
    for (let i = 0; i < 3; i++) {
      const instance = await testData.createInstanceForProcess({
        process: otherSetup.process,
        user: otherSetup.user,
        name: `Other Org Instance ${i + 1}`,
        budget: 50000,
      });
      // Grant access to User A (from first setup)
      await testData.grantProfileAccess(
        instance.profileId,
        setup.user.id,
        setup.userEmail,
      );
    }

    const caller = await createAuthenticatedCaller(setup.userEmail);

    const result = await caller.decision.listDecisionProfiles({
      limit: 10,
      ownerProfileId: setup.organization.profileId,
    });

    expect(result.items).toHaveLength(2);
    result.items.forEach((item) => {
      expect(item.processInstance.owner?.id).toBe(setup.organization.profileId);
    });

    // Also verify filtering by Org B works
    const otherResult = await caller.decision.listDecisionProfiles({
      limit: 10,
      ownerProfileId: otherSetup.organization.profileId,
    });

    expect(otherResult.items).toHaveLength(3);
    otherResult.items.forEach((item) => {
      expect(item.processInstance.owner?.id).toBe(
        otherSetup.organization.profileId,
      );
    });
  });

  it('should filter by both owner and status', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    // Set up Org A
    const setup = await testData.createDecisionSetup({
      instanceCount: 2,
      grantAccess: true,
    });

    // Publish one of the decisions in Org A
    const publishedInstance = await testData.createInstanceForProcess({
      process: setup.process,
      user: setup.user,
      name: 'Published Process A',
      budget: 100000,
      status: ProcessStatus.PUBLISHED,
    });

    await testData.grantProfileAccess(
      publishedInstance.profileId,
      setup.user.id,
      setup.userEmail,
    );

    // Set up Org B
    const otherSetup = await testData.createDecisionSetup({
      instanceCount: 2,
      grantAccess: true,
    });

    // Publish one of the decisions in Org B
    const otherPublishedInstance = await testData.createInstanceForProcess({
      process: otherSetup.process,
      user: otherSetup.user,
      name: 'Published Process B',
      budget: 100000,
      status: ProcessStatus.PUBLISHED,
    });

    // Grant access to User A (from first setup)
    await testData.grantProfileAccess(
      otherPublishedInstance.profileId,
      setup.user.id,
      setup.userEmail,
    );

    const caller = await createAuthenticatedCaller(setup.userEmail);

    const result = await caller.decision.listDecisionProfiles({
      limit: 10,
      ownerProfileId: setup.organization.profileId,
      status: [ProcessStatus.PUBLISHED],
    });

    expect(result.items).toHaveLength(1);
    expect(result.items[0]?.processInstance.status).toBe('published');
    expect(result.items[0]?.processInstance.owner?.id).toBe(
      setup.organization.profileId,
    );
  });

  it('should respect limit parameter and pagination', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    const setup = await testData.createDecisionSetup({
      instanceCount: 3,
      grantAccess: true,
    });

    const caller = await createAuthenticatedCaller(setup.userEmail);

    // Get first page
    const firstPage = await caller.decision.listDecisionProfiles({
      limit: 2,
      ownerProfileId: setup.organization.profileId,
    });

    expect(firstPage.items).toHaveLength(2);
    expect(firstPage.next).toBeDefined();

    // Get second page
    const secondPage = await caller.decision.listDecisionProfiles({
      limit: 2,
      cursor: firstPage.next!,
      ownerProfileId: setup.organization.profileId,
    });

    expect(secondPage.items).toHaveLength(1);
    expect(secondPage.next).toBeNull();
    expect(secondPage.items[0]?.id).not.toBe(firstPage.items[0]?.id);
    expect(secondPage.items[0]?.id).not.toBe(firstPage.items[1]?.id);
  });

  it('should include process and owner information', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });

    const caller = await createAuthenticatedCaller(setup.userEmail);

    const result = await caller.decision.listDecisionProfiles({
      limit: 10,
      ownerProfileId: setup.organization.profileId,
    });

    const profile = result.items[0];
    expect(profile?.processInstance.instanceData.templateId).toBeDefined();
    expect(profile?.processInstance.owner).toBeDefined();
    expect(profile?.processInstance.owner?.id).toBe(
      setup.organization.profileId,
    );
  });

  it('should exclude draft proposals from stats', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });

    const instance = setup.instance;

    const draftProposal = await testData.createProposal({
      userEmail: setup.userEmail,
      processInstanceId: instance.instance.id,
      proposalData: {
        title: 'Draft proposal',
        description: 'Still drafting',
      },
    });

    const submittedProposal = await testData.createProposal({
      userEmail: setup.userEmail,
      processInstanceId: instance.instance.id,
      proposalData: { title: 'Submitted proposal' },
    });

    const caller = await createAuthenticatedCaller(setup.userEmail);

    const submittedResult = await caller.decision.submitProposal({
      proposalId: submittedProposal.id,
    });

    expect(draftProposal.status).toBe(ProposalStatus.DRAFT);
    expect(submittedResult.status).toBe(ProposalStatus.SUBMITTED);

    const result = await caller.decision.listDecisionProfiles({
      limit: 10,
      ownerProfileId: setup.organization.profileId,
    });

    expect(result.items[0]?.processInstance.proposalCount).toBe(1);
    expect(result.items[0]?.processInstance.participantCount).toBe(1);
  });

  it('should return empty list when no decision profiles exist', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    const setup = await testData.createDecisionSetup({
      instanceCount: 0,
    });

    const caller = await createAuthenticatedCaller(setup.userEmail);

    const result = await caller.decision.listDecisionProfiles({
      limit: 10,
      ownerProfileId: setup.organization.profileId,
    });

    expect(result.items).toHaveLength(0);
    expect(result.next).toBeNull();
  });

  it('should only show profiles the user has access to', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    // Create a setup where the main user has access to 1 instance
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });

    // Create a different user who will own another instance
    const otherUser = await testData.createMemberUser({
      organization: setup.organization,
    });

    // Create an instance owned by the other user (so main user doesn't have access)
    const otherUserCaller = await createAuthenticatedCaller(otherUser.email);
    const otherUserInstance =
      await otherUserCaller.decision.createInstanceFromTemplate({
        templateId: setup.process.id,
        name: 'Other User Instance',
      });
    // Track the profile for cleanup
    testData.trackProfileForCleanup(otherUserInstance.id);

    const caller = await createAuthenticatedCaller(setup.userEmail);

    const result = await caller.decision.listDecisionProfiles({
      limit: 10,
      ownerProfileId: setup.organization.profileId,
    });

    // Main user should only see the profile they have access to
    expect(result.items).toMatchObject([
      {
        id: setup.instance.profileId,
        processInstance: {
          id: setup.instance.instance.id,
        },
      },
    ]);
  });

  it('lists a draft for an invited admin who is not its owner, and hides it from org members without access', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    const setup = await testData.createDecisionSetup({ instanceCount: 0 });
    const draft = await testData.createInstanceForProcess({
      process: setup.process,
      user: setup.user,
      name: 'Draft Process',
      status: ProcessStatus.DRAFT,
    });

    const [invitedAdmin, orgMember] = await Promise.all([
      testData.createMemberUser({ organization: setup.organization }),
      testData.createMemberUser({ organization: setup.organization }),
    ]);
    await testData.grantProfileAccess(
      draft.profileId,
      invitedAdmin.authUserId,
      invitedAdmin.email,
    );

    const [invitedAdminCaller, orgMemberCaller] = await Promise.all([
      createAuthenticatedCaller(invitedAdmin.email),
      createAuthenticatedCaller(orgMember.email),
    ]);
    const [invitedAdminDrafts, orgMemberDrafts] = await Promise.all([
      invitedAdminCaller.decision.listDecisionProfiles({
        limit: 10,
        status: [ProcessStatus.DRAFT],
      }),
      orgMemberCaller.decision.listDecisionProfiles({
        limit: 10,
        status: [ProcessStatus.DRAFT],
      }),
    ]);

    expect(invitedAdminDrafts.items.map((item) => item.id)).toEqual([
      draft.profileId,
    ]);
    expect(invitedAdminDrafts.items[0]?.processInstance.owner?.id).not.toBe(
      invitedAdmin.profileId,
    );
    expect(orgMemberDrafts.items).toHaveLength(0);
  });

  it('lists Open processes to a signed-in user with no access, with view-only access, and hides Closed processes and drafts', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({ instanceCount: 0 });
    const [openProcess, closedProcess, openDraft, outsiderSetup] =
      await Promise.all([
        testData.createInstanceForProcess({
          process: setup.process,
          user: setup.user,
          name: 'Open Process',
          status: ProcessStatus.PUBLISHED,
        }),
        testData.createInstanceForProcess({
          process: setup.process,
          user: setup.user,
          name: 'Closed Process',
          status: ProcessStatus.PUBLISHED,
          isPrivate: true,
        }),
        testData.createInstanceForProcess({
          process: setup.process,
          user: setup.user,
          name: 'Open Draft',
          status: ProcessStatus.DRAFT,
        }),
        testData.createDecisionSetup({ instanceCount: 0 }),
      ]);
    await Promise.all(
      [openProcess, closedProcess, openDraft].map((instance) =>
        testData.grantProfileAccess(
          instance.profileId,
          setup.user.id,
          setup.userEmail,
        ),
      ),
    );

    const [memberCaller, outsiderCaller] = await Promise.all([
      createAuthenticatedCaller(setup.userEmail),
      createAuthenticatedCaller(outsiderSetup.userEmail),
    ]);
    const [memberResult, outsiderResult] = await Promise.all([
      memberCaller.decision.listDecisionProfiles({
        limit: 10,
        ownerProfileId: setup.organization.profileId,
      }),
      outsiderCaller.decision.listDecisionProfiles({
        limit: 10,
        ownerProfileId: setup.organization.profileId,
      }),
    ]);

    expect(memberResult.items.map((item) => item.id).sort()).toEqual(
      [
        openProcess.profileId,
        closedProcess.profileId,
        openDraft.profileId,
      ].sort(),
    );
    expect(outsiderResult.items.map((item) => item.id)).toEqual([
      openProcess.profileId,
    ]);
    expect(outsiderResult.items[0]?.processInstance.access).toMatchObject({
      read: true,
      admin: false,
      update: false,
      submitProposals: false,
      vote: false,
    });
  });

  it('finds Open processes but not Closed ones when a user with no access searches', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({ instanceCount: 0 });
    const searchTerm = `Searchable${task.id.replace(/[^a-zA-Z0-9]/g, '')}`;
    const [openProcess, closedProcess, outsiderSetup] = await Promise.all([
      testData.createInstanceForProcess({
        process: setup.process,
        user: setup.user,
        name: `${searchTerm} Open`,
        status: ProcessStatus.PUBLISHED,
      }),
      testData.createInstanceForProcess({
        process: setup.process,
        user: setup.user,
        name: `${searchTerm} Closed`,
        status: ProcessStatus.PUBLISHED,
        isPrivate: true,
      }),
      testData.createDecisionSetup({ instanceCount: 0 }),
    ]);
    await testData.grantProfileAccess(
      closedProcess.profileId,
      setup.user.id,
      setup.userEmail,
    );

    const [memberCaller, outsiderCaller] = await Promise.all([
      createAuthenticatedCaller(setup.userEmail),
      createAuthenticatedCaller(outsiderSetup.userEmail),
    ]);
    const [memberResult, outsiderResult] = await Promise.all([
      memberCaller.decision.listDecisionProfiles({
        limit: 10,
        search: searchTerm,
      }),
      outsiderCaller.decision.listDecisionProfiles({
        limit: 10,
        search: searchTerm,
      }),
    ]);

    expect(memberResult.items.map((item) => item.id).sort()).toEqual(
      [openProcess.profileId, closedProcess.profileId].sort(),
    );
    expect(outsiderResult.items.map((item) => item.id)).toEqual([
      openProcess.profileId,
    ]);
  });

  it('should properly paginate through all items', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    // Create 5 instances to test multi-page pagination
    const setup = await testData.createDecisionSetup({
      instanceCount: 5,
      grantAccess: true,
    });

    const caller = await createAuthenticatedCaller(setup.userEmail);

    // Collect all profile IDs across pages
    const allProfileIds: string[] = [];
    let cursor: string | null | undefined;
    let pageCount = 0;

    // Paginate through all pages with limit of 2
    do {
      const page = await caller.decision.listDecisionProfiles({
        limit: 2,
        cursor,
        ownerProfileId: setup.organization.profileId,
      });

      allProfileIds.push(...page.items.map((item) => item.id));
      cursor = page.next;
      pageCount++;

      // Safety check to prevent infinite loops
      if (pageCount > 10) {
        throw new Error('Too many pages - possible infinite loop');
      }
    } while (cursor);

    // Verify we got all 5 items
    expect(allProfileIds).toHaveLength(5);

    // Verify no duplicates
    const uniqueIds = new Set(allProfileIds);
    expect(uniqueIds.size).toBe(5);

    // Verify we needed 3 pages (2 + 2 + 1)
    expect(pageCount).toBe(3);
  });

  it('should paginate correctly when ordering by name', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    const setup = await testData.createDecisionSetup({
      instanceCount: 0,
      grantAccess: false,
    });

    // Create instances with specific names to control ordering
    const names = [
      'Echo',
      'Bravo',

      'Alpha',
      'Delta',

      'Zoisa',
      'Charlie',

      'Dave',
      'Mary',

      'Nea',
    ];
    for (const name of names) {
      const instance = await testData.createInstanceForProcess({
        process: setup.process,
        user: setup.user,
        name,
        budget: 50000,
      });
      await testData.grantProfileAccess(
        instance.profileId,
        setup.user.id,
        setup.userEmail,
      );
    }

    const caller = await createAuthenticatedCaller(setup.userEmail);

    // Collect all names across pages, ordered by name ascending
    const allNames: string[] = [];
    let cursor: string | null | undefined;
    let pageCount = 0;

    do {
      const page = await caller.decision.listDecisionProfiles({
        limit: 2,
        cursor,
        orderBy: 'name',
        dir: 'asc',
        ownerProfileId: setup.organization.profileId,
      });

      allNames.push(...page.items.map((item) => item.name));
      cursor = page.next;
      pageCount++;

      if (pageCount > 10) {
        throw new Error('Too many pages - possible infinite loop');
      }
    } while (cursor);

    // Verify we got all  items
    expect(allNames).toHaveLength(9);

    // Verify no duplicates
    const uniqueNames = new Set(allNames);
    expect(uniqueNames.size).toBe(9);

    // Verify correct alphabetical order
    const sortedNames = [...allNames].sort();
    expect(allNames).toEqual(sortedNames);

    expect(pageCount).toBe(5);
  });

  it('lists a wizard-created draft that has no process', async ({
    task,
    onTestFinished,
  }) => {
    const { created, caller } = await createWizardDraft(task, onTestFinished);

    const result = await caller.decision.listDecisionProfiles({
      limit: 10,
      status: [ProcessStatus.DRAFT],
    });

    const profile = result.items.find((item) => item.id === created.id);
    expect(profile).toBeDefined();
    expect(profile?.processInstance.process).toBeNull();
  });
});

describeDecisionAccessTierGating('listDecisionProfiles', {
  noJwtNonPublic: accessTierGatingCell(
    'rejects no-JWT caller on non-public instance',
    async ({ task, onTestFinished, callers }) => {
      const testData = new TestDecisionsDataManager(task.id, onTestFinished);
      await testData.createDecisionSetup({ instanceCount: 0 });

      const caller = await callers.noJwt();

      await expectFailsAccessTierGate(
        caller.decision.listDecisionProfiles({ limit: 10 }),
        'none',
      );
    },
  ),

  anonJwtNonPublic: accessTierGatingCell(
    'rejects anon-JWT caller on non-public instance',
    async ({ task, onTestFinished, callers }) => {
      const testData = new TestDecisionsDataManager(task.id, onTestFinished);
      await testData.createDecisionSetup({ instanceCount: 0 });

      const caller = await callers.anonJwt();

      await expectFailsAccessTierGate(
        caller.decision.listDecisionProfiles({ limit: 10 }),
        'anon',
      );
    },
  ),

  userJwtNonPublic: accessTierGatingCell(
    'rejects user-JWT caller on non-public instance',
    async ({ task, onTestFinished, callers }) => {
      const testData = new TestDecisionsDataManager(task.id, onTestFinished);
      await testData.createDecisionSetup({ instanceCount: 0 });

      const caller = await callers.userJwt();

      await expectFailsAccessTierGate(
        caller.decision.listDecisionProfiles({ limit: 10 }),
        'user',
      );
    },
  ),

  networkJwtNonPublic: accessTierGatingCell(
    'admits network-JWT caller on non-public instance',
    async ({ task, onTestFinished, callers }) => {
      const testData = new TestDecisionsDataManager(task.id, onTestFinished);
      const setup = await testData.createDecisionSetup({ instanceCount: 0 });

      const caller = await callers.networkJwt(setup.userEmail);

      const result = await caller.decision.listDecisionProfiles({
        limit: 10,
        ownerProfileId: setup.organization.profileId,
      });
      expect(result.items).toBeDefined();
    },
  ),
});
