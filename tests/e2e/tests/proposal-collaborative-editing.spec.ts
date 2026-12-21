import type { FormJsonSchema } from '@op/common';
import {
  createDecisionInstance,
  createInstanceMember,
  createProposal,
  getSeededTemplate,
  grantDecisionProfileAccess,
} from '@op/common/testing/data';
import { ProposalStatus, collaborationDocuments } from '@op/db/schema';
import { db, eq } from '@op/db/test';
import type { Browser, Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';

import {
  TEST_USER_DEFAULT_PASSWORD,
  createSignedInStorageState,
  expect,
  test,
} from '../fixtures/index.js';

const COLLABORATIVE_TEMPLATE = {
  type: 'object' as const,
  required: ['title'],
  'x-field-order': ['title', 'details'],
  properties: {
    title: {
      type: 'string' as const,
      title: 'Title',
      'x-format': 'short-text' as const,
    },
    details: {
      type: 'string' as const,
      title: 'Details',
      description: 'Full proposal details',
      'x-format': 'long-text' as const,
    },
  },
} satisfies FormJsonSchema;

/** Hocuspocus stores a document a few seconds after the last change. */
const STORE_TIMEOUT = 30_000;

test.describe('Proposal collaborative editing', () => {
  test('two editors see each other, share typed text, and the text survives a reload from the stored document', async ({
    browser,
    org,
    supabaseAdmin,
  }) => {
    test.setTimeout(120_000);

    const template = await getSeededTemplate();
    const instance = await createDecisionInstance({
      processId: template.id,
      ownerProfileId: org.organizationProfile.id,
      authUserId: org.adminUser.authUserId,
      email: org.adminUser.email,
      schema: template.processSchema,
      proposalTemplate: COLLABORATIVE_TEMPLATE,
    });

    const collaborationDocId = `proposal-${randomUUID()}`;
    const [proposal, { user: collaborator }] = await Promise.all([
      createProposal({
        processInstanceId: instance.instance.id,
        submittedByProfileId: org.organizationProfile.id,
        authUserId: org.adminUser.authUserId,
        email: org.adminUser.email,
        proposalData: { title: 'Collaborative Proposal', collaborationDocId },
        status: ProposalStatus.DRAFT,
      }),
      createInstanceMember({
        supabaseAdmin,
        testId: `collab-editing-${randomUUID().slice(0, 6)}`,
        organization: org.organization,
        instanceProfileId: instance.profileId,
      }),
    ]);
    // Mirrors acceptProposalInvite: the Member role on the proposal lets the
    // collaborator open the draft, and the Member role on the decision grants
    // the decisions UPDATE that getCollabToken checks.
    await grantDecisionProfileAccess({
      profileId: proposal.profileId,
      authUserId: collaborator.authUserId,
      email: collaborator.email,
      isAdmin: false,
    });

    const editUrl = `/en/decisions/${instance.slug}/proposal/${proposal.profileId}/edit`;
    const [authorPage, collaboratorPage] = await Promise.all([
      openEditor({ browser, email: org.adminUser.email, url: editUrl }),
      openEditor({ browser, email: collaborator.email, url: editUrl }),
    ]);

    try {
      // Presence lists everyone except the viewer, so each sees one face.
      for (const page of [authorPage, collaboratorPage]) {
        await expect(
          page
            .getByRole('group', { name: 'People currently editing' })
            .getByRole('listitem'),
        ).toHaveCount(1, { timeout: 30_000 });
      }

      const authorText = `Written by the author ${randomUUID()}`;
      const collaboratorText = `Added by the collaborator ${randomUUID()}`;

      await typeIntoDetails({ page: authorPage, text: authorText });
      await expect(getDetailsEditor(collaboratorPage)).toContainText(
        authorText,
      );

      await typeIntoDetails({ page: collaboratorPage, text: collaboratorText });
      await expect(getDetailsEditor(authorPage)).toContainText(
        collaboratorText,
      );

      await expect
        .poll(() => getStoredFragmentsJson(collaborationDocId), {
          timeout: STORE_TIMEOUT,
        })
        .toContain(collaboratorText);

      const storedFragmentsJson =
        await getStoredFragmentsJson(collaborationDocId);
      expect(storedFragmentsJson).toContain(authorText);

      // With no editor left connected the server unloads the document, so the
      // reload has to read it back from Postgres.
      await authorPage.context().close();
      await collaboratorPage.reload({ waitUntil: 'domcontentloaded' });
      const reloadedEditor = getDetailsEditor(collaboratorPage);
      await expect(reloadedEditor).toContainText(authorText, {
        timeout: 30_000,
      });
      await expect(reloadedEditor).toContainText(collaboratorText);
    } finally {
      await Promise.all([
        authorPage.context().close(),
        collaboratorPage.context().close(),
      ]);
    }
  });
});

async function openEditor({
  browser,
  email,
  url,
}: {
  browser: Browser;
  email: string;
  url: string;
}): Promise<Page> {
  const storageState = await createSignedInStorageState({
    email,
    password: TEST_USER_DEFAULT_PASSWORD,
  });
  const context = await browser.newContext({ storageState });
  const page = await context.newPage();
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await expect(getDetailsEditor(page)).toBeVisible({ timeout: 30_000 });
  return page;
}

function getDetailsEditor(page: Page) {
  // ProseMirror renders the editable surface without a role.
  return page.getByTestId('field-details').locator('[contenteditable="true"]');
}

async function typeIntoDetails({ page, text }: { page: Page; text: string }) {
  const editor = getDetailsEditor(page);
  await editor.click();
  await page.keyboard.press('ControlOrMeta+End');
  await page.keyboard.type(` ${text}`);
}

/** The stored `fragments_json`, serialized so a poll can look for a substring. */
async function getStoredFragmentsJson(name: string): Promise<string | null> {
  const [document] = await db
    .select({ fragmentsJson: collaborationDocuments.fragmentsJson })
    .from(collaborationDocuments)
    .where(eq(collaborationDocuments.name, name));
  return document ? JSON.stringify(document.fragmentsJson) : null;
}
