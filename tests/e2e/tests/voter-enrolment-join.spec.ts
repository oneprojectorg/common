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

    const termId = (categoryLabel: string) => {
      const term = terms.find((t) => t.label === categoryLabel);
      if (!term) {
        throw new Error(`Expected a taxonomy term for ${categoryLabel}`);
      }
      return term.taxonomyTermId;
    };

    // One proposal per category. The card reads the label from
    // proposalData; the server filters and validates by the junction row,
    // so both are written.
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

  /** Registers the voter for a category and opens the ballot. */
  async function registerFor(page: Page, dialog: Locator, category: string) {
    await dialog.getByRole('combobox', { name: 'Choose yours' }).click();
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
    await registerFor(page, dialog, north);

    // The ballot opens on the voter's own category. The label is isolated
    // for bidi, so match it rather than the whole name.
    const ownTab = page.getByRole('tab', { selected: true });
    await expect(ownTab).toBeVisible({ timeout: 15000 });
    await expect(ownTab).toContainText('Proposals in');
    await expect(ownTab).toContainText(north);
  });

  test('a registered voter casts a ballot within their category', async ({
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

    const ownTab = page.getByRole('tab', { selected: true });
    await expect(ownTab).toContainText(north, { timeout: 15000 });

    const card = (title: string) =>
      page
        .getByRole('button', { name: /select proposal/i })
        .filter({ hasText: title });
    const toggle = (title: string) => card(title).getByRole('checkbox');

    // The voter's own tab lists only their category.
    await expect(card(northProposal.title)).toBeVisible({ timeout: 15000 });
    await expect(card(southProposal.title)).toHaveCount(0);
    await toggle(northProposal.title).click();
    await expect(toggle(northProposal.title)).toBeChecked();
    await expect(page.getByText('1 proposal selected')).toBeVisible();

    // Every proposal shows on the full list, but one outside the voter's
    // category cannot go on the ballot: the server would refuse it.
    await page.getByRole('tab', { name: 'All proposals' }).click();
    await expect(card(southProposal.title)).toHaveAttribute(
      'aria-disabled',
      'true',
      { timeout: 15000 },
    );
    // aria-disabled, not disabled, so a press can explain itself; Playwright
    // treats it as disabled and would wait forever without force.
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

    // The sign-up link carries ?enrol=1; following it again once registered
    // must not reopen registration.
    await page.goto(`/en/decisions/${slug}/current?enrol=1`);
    // The own-category tab needs the enrolment loaded, which is what the gate
    // decides on; checking for no dialog before that would pass vacuously.
    // A cast ballot opens on "My ballot", so look for the tab, not the
    // selection.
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
