import {
  createDecisionInstance,
  ensureProposalCategoryTerms,
  getSeededTemplate,
  makeDecisionPublic,
} from '@op/common/testing/data';
import type { Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';

import {
  anonymousStorageState,
  createOrganization,
  createSupabaseAdminClient,
  expect,
  test,
} from '../fixtures/index.js';

/**
 * A public voter registers from the ballot: sign up in the enrolment dialog,
 * come back to the decision, choose a category, affirm, and land on a ballot
 * scoped to that category.
 */
test.describe('Voter enrolment from a public ballot', () => {
  test.use({ storageState: anonymousStorageState() });

  const admin = createSupabaseAdminClient();

  /** A public decision in its voting phase, with two categories to register for. */
  async function seedPublicVotingDecision({ boundary = false } = {}) {
    const label = randomUUID().slice(0, 6);
    const north = `North ${label}`;
    const categories = [north, `South ${label}`].map((categoryLabel) => ({
      id: categoryLabel,
      label: categoryLabel,
      description: '',
    }));
    const [org, template] = await Promise.all([
      createOrganization({
        testId: `enrol-${label}`,
        supabaseAdmin: admin,
        users: { admin: 1, member: 0 },
      }),
      getSeededTemplate(),
      ensureProposalCategoryTerms(categories.map((category) => category.label)),
    ]);
    const instance = await createDecisionInstance({
      processId: template.id,
      ownerProfileId: org.organizationProfile.id,
      authUserId: org.adminUser.authUserId,
      email: org.adminUser.email,
      name: `Enrolment ${label}`,
      categories,
      schema: {
        id: 'voter-enrolment-e2e',
        version: '1.0.0',
        name: 'Voter enrolment e2e',
        description: 'A voting phase that asks voters to register',
        phases: [
          {
            id: 'submission',
            name: 'Submission',
            rules: {
              proposals: { submit: true },
              voting: { submit: false },
              advancement: { method: 'manual' as const },
            },
          },
          {
            id: 'voting',
            name: 'Voting',
            rules: {
              proposals: { submit: false },
              voting: {
                submit: true,
                enrolment: {
                  attestation: 'I confirm that I live in the area.',
                  boundary,
                  chooseCategory: true,
                },
              },
              advancement: { method: 'manual' as const },
            },
          },
        ],
      },
      currentStateId: 'voting',
    });
    await makeDecisionPublic({ profileId: instance.profileId });
    return { slug: instance.slug, label, north };
  }

  /** From the ballot, through the welcome dialog, to the claimed account's return. */
  async function signUpFromBallot(
    page: Page,
    { slug, label }: { slug: string; label: string },
  ) {
    await page.goto(`/en/decisions/${slug}/current`, {
      waitUntil: 'networkidle',
    });
    await page.getByRole('button', { name: 'Start voting' }).click();

    const dialog = page
      .getByRole('dialog')
      .and(page.locator(':not([data-slot="toast"])'));
    await expect(
      dialog.getByRole('heading', { name: `Welcome to Enrolment ${label}` }),
    ).toBeVisible({ timeout: 15000 });

    const email = `voter-${randomUUID().slice(0, 8)}@example.com`;
    await dialog.getByRole('textbox', { name: 'Email' }).fill(email);
    // The policies are agreed to here: there is no onboarding screen between
    // the claim and the ballot.
    await dialog
      .getByRole('checkbox', { name: 'I agree to the' })
      .check({ force: true });

    // Confirmations are off in e2e, so sending the code claims the account at
    // once and brings the voter straight back to the ballot.
    await dialog.getByRole('button', { name: 'Email me a code' }).click();
    await expect(page).toHaveURL(
      new RegExp(`/decisions/${slug}/current\\?enrol=1`),
      { timeout: 20000 },
    );
    await expect(page).not.toHaveURL(/\/start/);

    await expect(
      dialog.getByRole('heading', { name: 'Where do you live?' }),
    ).toBeVisible({ timeout: 15000 });
    return dialog;
  }

  test('a visitor signs up from the ballot and registers for a category', async ({
    page,
  }) => {
    const { slug, label, north } = await seedPublicVotingDecision();
    const dialog = await signUpFromBallot(page, { slug, label });

    await dialog.getByRole('combobox', { name: 'Choose yours' }).click();
    await page.getByRole('option', { name: north }).click();
    await dialog
      .getByRole('checkbox', { name: 'I confirm that I live in the area.' })
      .check({ force: true });
    await dialog.getByRole('button', { name: 'Finish registering' }).click();

    await expect(
      dialog.getByRole('heading', { name: "You're registered to vote." }),
    ).toBeVisible({ timeout: 15000 });
    await dialog.getByRole('button', { name: 'Start voting' }).click();

    // The ballot opens on the voter's own category. The label is isolated
    // for bidi, so match it rather than the whole name.
    const ownTab = page.getByRole('tab', { selected: true });
    await expect(ownTab).toBeVisible({ timeout: 15000 });
    await expect(ownTab).toContainText('Proposals in');
    await expect(ownTab).toContainText(north);
  });

  test('a visitor who must give an address comes back to a clean address step', async ({
    page,
  }) => {
    const { slug, label } = await seedPublicVotingDecision({ boundary: true });
    const dialog = await signUpFromBallot(page, { slug, label });

    await expect(
      dialog.getByRole('textbox', { name: 'Home address' }),
    ).toBeVisible();
    await expect(dialog.getByRole('alert')).toHaveCount(0);
    await expect(dialog).not.toContainText("couldn't");
  });
});
