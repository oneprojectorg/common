import {
  type CreateOrganizationResult,
  createDecisionInstance,
  createInstanceMember,
  getSeededTemplate,
} from '@op/common/testing/data';
import type { Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';

import {
  TEST_USER_DEFAULT_PASSWORD,
  authenticateAsUser,
  expect,
  test,
} from '../fixtures/index.js';

test.describe('Process admin shell', () => {
  test('an admin opens the process page for their decision', async ({
    authenticatedPage,
    org,
  }) => {
    const { instance, processPagePath } = await seedDecision(org);

    await authenticatedPage.goto(processPagePath, {
      waitUntil: 'domcontentloaded',
    });

    await expect(
      authenticatedPage.getByRole('heading', { name: instance.name, level: 1 }),
    ).toBeVisible({ timeout: 15_000 });
    await expect(
      authenticatedPage.getByRole('heading', {
        name: 'Process Overview',
        level: 2,
      }),
    ).toBeVisible();
    await expect(
      authenticatedPage.getByRole('heading', {
        name: 'About the process',
        level: 2,
      }),
    ).toBeVisible();
    await expect(
      authenticatedPage.getByRole('button', { name: 'Settings' }),
    ).toBeVisible();
    await expect(
      authenticatedPage.getByRole('button', { name: 'Toggle sidebar' }),
    ).toBeVisible();
    await expect(
      authenticatedPage.getByRole('link', { name: 'Save and exit' }),
    ).toHaveCount(0);
  });

  test('a participant who is not an admin opens the process page but not its phase editor', async ({
    browser,
    org,
    supabaseAdmin,
  }) => {
    const { instance, processPagePath, phasePath } = await seedDecision(org);

    const { user: memberUser } = await createInstanceMember({
      supabaseAdmin,
      testId: `process-admin-shell-${randomUUID().slice(0, 8)}`,
      instanceProfileId: instance.profileId,
    });

    const memberContext = await browser.newContext();
    try {
      const memberPage = await memberContext.newPage();
      await authenticateAsUser(memberPage, {
        email: memberUser.email,
        password: TEST_USER_DEFAULT_PASSWORD,
      });

      await memberPage.goto(processPagePath, {
        waitUntil: 'domcontentloaded',
      });
      await expect(
        memberPage.getByRole('heading', { name: instance.name, level: 1 }),
      ).toBeVisible({ timeout: 15_000 });

      await memberPage.goto(phasePath, {
        waitUntil: 'domcontentloaded',
      });

      await expectForbidden(memberPage, instance.name);
    } finally {
      await memberContext.close();
    }
  });

  test.describe('signed out', () => {
    test.use({ storageState: { cookies: [], origins: [] } });

    test('a signed-out visitor is sent to login from a private decision', async ({
      page,
      org,
    }) => {
      const { instance, processPagePath } = await seedDecision(org);

      await page.goto(processPagePath, { waitUntil: 'domcontentloaded' });

      await expect(page).toHaveURL(/\/login\?redirect=/, { timeout: 15_000 });
      expect(new URL(page.url()).searchParams.get('redirect')).toBe(
        processPagePath,
      );
      await expect(
        page.getByRole('heading', { name: instance.name, level: 1 }),
      ).toHaveCount(0);
    });

    test('a signed-out visitor is sent to login from the phase editor', async ({
      page,
      org,
    }) => {
      const { instance, phasePath } = await seedDecision(org);

      await page.goto(phasePath, { waitUntil: 'domcontentloaded' });

      await expect(page).toHaveURL(/\/login\?redirect=/, { timeout: 15_000 });
      expect(new URL(page.url()).searchParams.get('redirect')).toBe(phasePath);
      await expect(
        page.getByRole('heading', { name: instance.name, level: 1 }),
      ).toHaveCount(0);
    });
  });
});

async function seedDecision(org: CreateOrganizationResult) {
  const template = await getSeededTemplate();
  const instance = await createDecisionInstance({
    processId: template.id,
    ownerProfileId: org.organizationProfile.id,
    authUserId: org.adminUser.authUserId,
    email: org.adminUser.email,
    schema: template.processSchema,
    storePhaseRows: true,
  });

  const [phaseSlug] = Object.values(instance.phaseSlugs);
  if (!phaseSlug) {
    throw new Error('The seeded decision has no stored phase');
  }

  return {
    instance,
    processPagePath: `/en/decisions/${instance.slug}`,
    phasePath: `/en/decisions/${instance.slug}/phase/${phaseSlug}`,
  };
}

async function expectForbidden(page: Page, decisionName: string) {
  await expect(
    page.getByRole('heading', {
      name: "You don't have access to this page",
      level: 1,
    }),
  ).toBeVisible({ timeout: 15_000 });
  await expect(
    page.getByRole('heading', { name: decisionName, level: 1 }),
  ).toHaveCount(0);
}
