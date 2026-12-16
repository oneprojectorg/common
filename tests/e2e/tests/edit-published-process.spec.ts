import {
  createDecisionInstance,
  getSeededTemplate,
} from '@op/common/testing/data';

import { expect, test } from '../fixtures/index.js';

test.use({ viewport: { width: 1440, height: 900 } });

test.describe('Edit Published Process', () => {
  test('proposal template fields survive section navigation', async ({
    authenticatedPage,
    org,
  }) => {
    test.setTimeout(120_000);

    // 1. Create a published process instance
    const template = await getSeededTemplate();
    const instance = await createDecisionInstance({
      processId: template.id,
      ownerProfileId: org.organizationProfile.id,
      authUserId: org.adminUser.authUserId,
      email: org.adminUser.email,
      schema: template.processSchema,
    });

    // 2. Navigate to the process builder editor
    await authenticatedPage.goto(`/en/decisions/${instance.slug}/edit`);

    const sidebarNav = authenticatedPage.getByRole('navigation', {
      name: 'Section navigation',
    });

    // 3. Wait for the editor to load
    await expect(
      authenticatedPage.getByRole('heading', { name: 'Process Settings' }),
    ).toBeVisible({
      timeout: 18_000,
    });

    // 4. Navigate to Proposal Template
    const templateButton = sidebarNav.getByRole('button', {
      name: 'Proposal Template',
    });
    await templateButton.click();
    await expect(
      authenticatedPage.getByText('Proposal template').first(),
    ).toBeVisible({ timeout: 12_000 });

    // 5. Add a custom field via the sidebar
    const addFieldButton = authenticatedPage.getByRole('button', {
      name: 'Add field',
    });
    await expect(addFieldButton).toBeVisible({ timeout: 6_000 });
    // "Add field" adds a short-text field directly (no type menu).
    await addFieldButton.click();

    // 6. Verify the field was added (card appears in the sortable list)
    await expect(authenticatedPage.getByText('Short text').first()).toBeVisible(
      { timeout: 6_000 },
    );

    // 7. Navigate away to Process Settings (nav item labeled "General
    //    Information"; the page it opens is headed "Process Settings").
    const settingsButton = sidebarNav.getByRole('button', {
      name: 'General Information',
    });
    await settingsButton.click();
    await expect(
      authenticatedPage.getByRole('heading', { name: 'Process Settings' }),
    ).toBeVisible({
      timeout: 12_000,
    });

    // 8. Navigate back to Proposal Template
    await templateButton.click();
    await expect(
      authenticatedPage.getByText('Proposal template').first(),
    ).toBeVisible({ timeout: 12_000 });

    // 9. Verify the custom field is still there
    await expect(authenticatedPage.getByText('Short text').first()).toBeVisible(
      { timeout: 6_000 },
    );
  });
});
