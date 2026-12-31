import {
  addProposalToCategory,
  createDecisionInstance,
  createProposal,
  ensureProposalCategoryTerms,
  getSeededTemplate,
  makeDecisionPublic,
} from '@op/common/testing/data';
import {
  ProposalStatus,
  decisionVoterEnrolments,
  decisionsVoteProposals,
  decisionsVoteSubmissions,
} from '@op/db/schema';
import { db, eq } from '@op/db/test';
import type { Locator, Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';

import {
  anonymousStorageState,
  createOrganization,
  createSupabaseAdminClient,
  expect,
  test,
} from '../fixtures/index.js';

// One journey; the edges (address lookups, refusals, rule combinations) are
// covered by the service's property and integration tests.
test.describe('Voter enrolment from a public ballot', () => {
  test.use({ storageState: anonymousStorageState() });

  const admin = createSupabaseAdminClient();

  /** Asks for an address, offers the choice instead, and has two categories. */
  async function seedPublicVotingDecision() {
    const label = randomUUID().slice(0, 6);
    const north = `North ${label}`;
    const south = `South ${label}`;
    const categories = [north, south].map((categoryLabel) => ({
      id: categoryLabel,
      label: categoryLabel,
      description: '',
    }));
    const [org, template, terms] = await Promise.all([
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
                  boundary: true,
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

    const termId = (categoryLabel: string) => {
      const term = terms.find((t) => t.label === categoryLabel);
      if (!term) {
        throw new Error(`Expected a taxonomy term for ${categoryLabel}`);
      }
      return term.taxonomyTermId;
    };

    // The card reads the label from proposalData; the server filters by the
    // junction row, so both are written.
    const [northProposal, southProposal] = await Promise.all(
      [north, south].map(async (categoryLabel) => {
        const title = `${categoryLabel} community garden`;
        const proposal = await createProposal({
          processInstanceId: instance.instance.id,
          submittedByProfileId: org.organizationProfile.id,
          status: ProposalStatus.SUBMITTED,
          proposalData: {
            title,
            description: `<p>${title} details.</p>`,
            category: categoryLabel,
          },
        });
        await addProposalToCategory({
          proposalId: proposal.id,
          taxonomyTermId: termId(categoryLabel),
        });
        return { id: proposal.id, title };
      }),
    );
    if (!northProposal || !southProposal) {
      throw new Error('Expected a proposal in each category');
    }

    return {
      slug: instance.slug,
      instanceId: instance.instance.id,
      label,
      north,
      northTermId: termId(north),
      northProposal,
      southProposal,
    };
  }

  async function registerFor(page: Page, dialog: Locator, category: string) {
    await dialog
      .getByRole('combobox', { name: 'Or choose it yourself' })
      .click();
    await page.getByRole('option', { name: category }).click();
    await dialog
      .getByRole('checkbox', { name: 'I confirm that I live in the area.' })
      .check({ force: true });
    await dialog.getByRole('button', { name: 'Finish registering' }).click();

    await expect(
      dialog.getByRole('heading', { name: "You're registered to vote." }),
    ).toBeVisible({ timeout: 15000 });
    await dialog.getByRole('button', { name: 'Start voting' }).click();
  }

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
    await dialog
      .getByRole('checkbox', { name: 'I agree to the' })
      .check({ force: true });

    // Confirmations are off in e2e, so sending the code claims the account.
    await dialog.getByRole('button', { name: 'Email me a code' }).click();
    await expect(page).toHaveURL(
      new RegExp(`/decisions/${slug}/current\\?enrol=1`),
      { timeout: 20000 },
    );
    await expect(page).not.toHaveURL(/\/start/);

    await expect(
      dialog.getByRole('heading', { name: 'Where do you live?' }),
    ).toBeVisible({ timeout: 15000 });
    await expect(
      dialog.getByRole('combobox', { name: 'Home address' }),
    ).toBeVisible();
    await expect(dialog.getByRole('alert')).toHaveCount(0);
    await expect(dialog).not.toContainText("couldn't");
    return dialog;
  }

  test('a visitor signs up from the ballot, registers for a category and casts a ballot within it', async ({
    page,
  }) => {
    const {
      slug,
      instanceId,
      label,
      north,
      northTermId,
      northProposal,
      southProposal,
    } = await seedPublicVotingDecision();
    const dialog = await signUpFromBallot(page, { slug, label });
    await registerFor(page, dialog, north);

    // The label is bidi-isolated, so match it rather than the whole name.
    const ownTab = page.getByRole('tab', { selected: true });
    await expect(ownTab).toBeVisible({ timeout: 15000 });
    await expect(ownTab).toContainText('Proposals in');
    await expect(ownTab).toContainText(north);

    const card = (title: string) =>
      page
        .getByRole('button', { name: /select proposal/i })
        .filter({ hasText: title });
    const toggle = (title: string) => card(title).getByRole('checkbox');

    await expect(card(northProposal.title)).toBeVisible({ timeout: 15000 });
    await expect(card(southProposal.title)).toHaveCount(0);
    await toggle(northProposal.title).click();
    await expect(toggle(northProposal.title)).toBeChecked();
    await expect(page.getByText('1 proposal selected')).toBeVisible();

    await page.getByRole('tab', { name: 'All proposals' }).click();
    await expect(card(southProposal.title)).toHaveAttribute(
      'aria-disabled',
      'true',
      { timeout: 15000 },
    );
    // Playwright treats aria-disabled as disabled and would wait forever.
    await toggle(southProposal.title).click({ force: true });
    const hint = page.locator('[data-slot="toast"]').filter({
      hasText: 'Your ballot is for',
    });
    await expect(hint).toContainText(north);
    await expect(hint).toContainText('This proposal is outside it.');
    await expect(toggle(southProposal.title)).not.toBeChecked();
    await expect(page.getByText('1 proposal selected')).toBeVisible();

    await page.getByRole('button', { name: 'Submit my votes' }).click();
    const review = page.getByRole('dialog', { name: 'Review your votes' });
    await expect(
      review
        .getByRole('list', { name: 'Selected proposals' })
        .getByRole('heading', { level: 3 }),
    ).toHaveText([northProposal.title]);
    await review.getByRole('button', { name: 'Submit votes' }).click();
    await expect(review).toBeHidden({ timeout: 15000 });

    const [submission] = await db
      .select({ id: decisionsVoteSubmissions.id })
      .from(decisionsVoteSubmissions)
      .where(eq(decisionsVoteSubmissions.processInstanceId, instanceId));
    if (!submission) {
      throw new Error('Expected the ballot to be recorded');
    }
    const votes = await db
      .select({ proposalId: decisionsVoteProposals.proposalId })
      .from(decisionsVoteProposals)
      .where(eq(decisionsVoteProposals.voteSubmissionId, submission.id));
    expect(votes.map((vote) => vote.proposalId)).toEqual([northProposal.id]);

    const [enrolment] = await db
      .select({
        enrolledAt: decisionVoterEnrolments.enrolledAt,
        taxonomyTermId: decisionVoterEnrolments.taxonomyTermId,
      })
      .from(decisionVoterEnrolments)
      .where(eq(decisionVoterEnrolments.processInstanceId, instanceId));
    if (!enrolment) {
      throw new Error('Expected the voter to be enrolled');
    }
    expect(enrolment.enrolledAt).not.toBeNull();
    expect(enrolment.taxonomyTermId).toBe(northTermId);

    // Revisiting the sign-up link once registered must not reopen registration.
    await page.goto(`/en/decisions/${slug}/current?enrol=1`);
    // Wait for the term tab, or the no-dialog check passes vacuously. A cast
    // ballot opens on "My ballot", so find the tab by text.
    await expect(
      page.getByRole('tab').filter({ hasText: 'Proposals in' }),
    ).toContainText(north, { timeout: 15000 });
    await expect(
      page.getByRole('heading', { name: 'Your ballot is in.' }),
    ).toBeVisible();
    await expect(
      page.getByRole('dialog').and(page.locator(':not([data-slot="toast"])')),
    ).toHaveCount(0);
    await expect(
      page.getByRole('button', { name: 'Submit my votes' }),
    ).toHaveCount(0);
  });
});
