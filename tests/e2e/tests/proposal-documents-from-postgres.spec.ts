import type { DecisionSchemaDefinition, FormJsonSchema } from '@op/common';
import {
  createCollaborationDocument,
  createCollaborationDocumentVersion,
  createDecisionInstance,
  createProposal,
  createReviewScenario,
  getSeededTemplate,
  grantInstanceReviewerRole,
  grantInstanceVoterRole,
  testReviewFormSchema,
  testReviewPhaseSchema,
  testVotingPhaseSchema,
} from '@op/common/testing/data';
import {
  ProposalStatus,
  collaborationDocuments,
  decisionsVoteProposals,
  decisionsVoteSubmissions,
  proposals,
} from '@op/db/schema';
import { db, eq } from '@op/db/test';
import type { Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';

import { expect, test } from '../fixtures/index.js';

/**
 * Every server read of proposal content comes from `collaboration_documents`,
 * which the Hocuspocus server writes, or from a version saved from it; no
 * TipTap Cloud configuration is set.
 */

/** Hocuspocus stores a document a few seconds after the last change. */
const STORE_TIMEOUT = 30_000;

const DETAILS_TEMPLATE = {
  type: 'object' as const,
  required: ['title', 'details'],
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
      'x-format': 'long-text' as const,
      minLength: 1,
    },
  },
} satisfies FormJsonSchema;

const [votingPhase] = testVotingPhaseSchema.phases;

const VOTER_BUDGET_SCHEMA = {
  ...testVotingPhaseSchema,
  phases: [
    {
      ...votingPhase,
      rules: {
        ...votingPhase.rules,
        voting: { submit: true, ranked: true, voterBudget: 1000 },
      },
    },
    {
      id: 'results',
      name: 'Results',
      rules: {
        proposals: { submit: false },
        voting: { submit: false },
        advancement: { method: 'manual' as const },
      },
    },
  ],
} satisfies DecisionSchemaDefinition;

test.describe('Proposal documents read from Postgres', () => {
  test('blocks submit while a required field is empty, submits text typed just before, and shows it on the proposal page and the list card', async ({
    authenticatedPage: page,
    org,
  }) => {
    test.setTimeout(180_000);

    const template = await getSeededTemplate();
    const { instance, slug } = await createDecisionInstance({
      processId: template.id,
      ownerProfileId: org.organizationProfile.id,
      authUserId: org.adminUser.authUserId,
      email: org.adminUser.email,
      schema: withEditAfterSubmission(template.processSchema),
      proposalTemplate: DETAILS_TEMPLATE,
    });
    const collaborationDocId = `proposal-${randomUUID()}`;
    const proposal = await createProposal({
      processInstanceId: instance.id,
      submittedByProfileId: org.organizationProfile.id,
      authUserId: org.adminUser.authUserId,
      email: org.adminUser.email,
      proposalData: { title: '', collaborationDocId },
      status: ProposalStatus.DRAFT,
    });

    const title = `Stored proposal ${randomUUID().slice(0, 8)}`;
    const details = `Typed details ${randomUUID()}`;

    await page.goto(
      `/en/decisions/${slug}/proposal/${proposal.profileId}/edit`,
      { waitUntil: 'domcontentloaded' },
    );
    const submitButton = page.getByRole('button', {
      name: 'Submit',
      exact: true,
    });
    await expect(submitButton).toBeVisible({ timeout: 36_000 });

    await page.getByTestId('field-title').getByRole('textbox').click();
    await page.keyboard.type(title);

    await submitButton.click();
    const issues = page
      .locator('[data-slot="toast"]')
      .filter({ hasText: 'Please fix the following issues:' });
    await expect(issues).toBeVisible({ timeout: 6_000 });
    await expect(issues).toContainText('Details');
    await expect(issues).not.toContainText('Title');

    // Submitted right after the last keystroke, inside Hocuspocus's store
    // debounce: the server validates the stored document, so this passes only
    // if submit flushes the pending edits to Postgres first.
    await page.getByTestId('field-details').locator('.ProseMirror').click();
    await page.keyboard.type(details);
    await submitButton.click();

    await expect(page).not.toHaveURL(/\/edit(?:[/?#]|$)/, { timeout: 30_000 });
    await expect
      .poll(() => getProposalStatus(proposal.id), { timeout: 10_000 })
      .toBe(ProposalStatus.SUBMITTED);

    await page.goto(`/en/decisions/${slug}/proposal/${proposal.profileId}`, {
      waitUntil: 'domcontentloaded',
    });
    await expect(page.getByRole('heading', { name: title })).toBeVisible({
      timeout: 30_000,
    });
    await expect(page.getByText(details)).toBeVisible();

    await page.goto(`/en/decisions/${slug}/current`, {
      waitUntil: 'domcontentloaded',
    });
    const card = page
      .getByTestId('proposal-card')
      .filter({ has: page.getByRole('link', { name: title }) });
    await expect(card).toBeVisible({ timeout: 30_000 });
    await expect(card).toContainText(details);

    // An edit after submission reaches the live document but not the
    // submitted version, which the proposal page and the list show.
    const laterEdit = `Edited after submission ${randomUUID()}`;
    await page.goto(
      `/en/decisions/${slug}/proposal/${proposal.profileId}/edit`,
      { waitUntil: 'domcontentloaded' },
    );
    const detailsEditor = page
      .getByTestId('field-details')
      .locator('.ProseMirror');
    await expect(detailsEditor).toContainText(details, { timeout: 36_000 });
    await detailsEditor.click();
    await page.keyboard.press('ControlOrMeta+End');
    await page.keyboard.type(` ${laterEdit}`);
    await expect
      .poll(() => getStoredFragmentsJson(collaborationDocId), {
        timeout: STORE_TIMEOUT,
      })
      .toContain(laterEdit);

    await page.goto(`/en/decisions/${slug}/proposal/${proposal.profileId}`, {
      waitUntil: 'domcontentloaded',
    });
    // While a production page streams, React keeps a hidden copy of the content.
    await expect(page.getByText(details).filter({ visible: true })).toBeVisible(
      { timeout: 30_000 },
    );
    await expect(page.getByText(laterEdit)).toHaveCount(0);

    await page.goto(`/en/decisions/${slug}/current`, {
      waitUntil: 'domcontentloaded',
    });
    await expect(card).toContainText(details, { timeout: 30_000 });
    await expect(card).not.toContainText(laterEdit);
  });

  test('shows the submitted version, not later edits, on the review screen', async ({
    authenticatedPage: page,
    org,
  }) => {
    const title = `Reviewed proposal ${randomUUID().slice(0, 8)}`;
    const summary = `Submitted summary ${randomUUID()}`;
    const laterEdit = `Edited after submission ${randomUUID()}`;

    const template = await getSeededTemplate();
    const [{ instance, slug, profileId }, document] = await Promise.all([
      createDecisionInstance({
        processId: template.id,
        ownerProfileId: org.organizationProfile.id,
        authUserId: org.adminUser.authUserId,
        email: org.adminUser.email,
        schema: testReviewPhaseSchema,
        currentStateId: 'review',
        reviewFormSchema: testReviewFormSchema,
      }),
      createCollaborationDocument({
        fragments: {
          title: paragraphDocument(title),
          summary: paragraphDocument(laterEdit),
        },
      }),
    ]);
    const version = await createCollaborationDocumentVersion({
      name: document.name,
      fragments: {
        title: paragraphDocument(title),
        summary: paragraphDocument(summary),
      },
    });
    // The default Admin role holds no phase actions.
    await grantInstanceReviewerRole({
      instanceProfileId: profileId,
      authUserId: org.adminUser.authUserId,
      email: org.adminUser.email,
    });
    const { assignment } = await createReviewScenario({
      instance: { id: instance.id },
      author: {
        profileId: org.organizationProfile.id,
        authUserId: org.adminUser.authUserId,
        email: org.adminUser.email,
      },
      reviewer: { profileId: org.adminUser.profileId },
      // A stale snapshot that loses to the document.
      proposalData: {
        title: 'Stale snapshot title',
        collaborationDocId: document.name,
        collaborationDocVersionId: version.id,
      },
    });

    await page.goto(`/en/decisions/${slug}/reviews/${assignment.id}`, {
      waitUntil: 'domcontentloaded',
    });
    await expect(page.getByText(summary).filter({ visible: true })).toBeVisible(
      { timeout: 36_000 },
    );
    await expect(page.getByText(title).first()).toBeVisible();
    await expect(page.getByText(laterEdit)).toHaveCount(0);
  });

  test('prices ballot picks from the budget stored in the document', async ({
    authenticatedPage: page,
    org,
  }) => {
    test.setTimeout(90_000);

    const template = await getSeededTemplate();
    const { instance, slug, name, profileId } = await createDecisionInstance({
      processId: template.id,
      ownerProfileId: org.organizationProfile.id,
      authUserId: org.adminUser.authUserId,
      email: org.adminUser.email,
      schema: VOTER_BUDGET_SCHEMA,
    });
    await grantInstanceVoterRole({
      instanceProfileId: profileId,
      authUserId: org.adminUser.authUserId,
      email: org.adminUser.email,
    });

    // `proposalData` prices both at 100, which would fit the budget together;
    // the documents price them at 600 and 500, which do not.
    const prices = { 'Riverside Bike Path': 600, 'Harbor Reading Room': 500 };
    const [bikePath] = await Promise.all(
      Object.entries(prices).map(async ([title, amount]) => {
        const document = await createCollaborationDocument({
          fragments: {
            title: paragraphDocument(title),
            budget: paragraphDocument(
              JSON.stringify({ amount, currency: 'USD' }),
            ),
          },
        });
        return createProposal({
          processInstanceId: instance.id,
          submittedByProfileId: org.organizationProfile.id,
          status: ProposalStatus.SUBMITTED,
          proposalData: {
            title,
            budget: { amount: 100, currency: 'USD' },
            collaborationDocId: document.name,
          },
        });
      }),
    );
    if (!bikePath) {
      throw new Error('Expected the Riverside Bike Path proposal');
    }

    await page.goto(`/en/decisions/${slug}/current`, {
      waitUntil: 'domcontentloaded',
    });
    await expect(page.getByRole('heading', { name, level: 2 })).toBeVisible({
      timeout: 30_000,
    });
    await page
      .getByRole('dialog', { name: 'Pick proposals within your budget' })
      .getByRole('button', { name: 'Skip' })
      .click();

    await ballotToggle({ page, title: 'Riverside Bike Path' }).click();
    await expect(
      page.getByRole('progressbar', { name: 'Budget allocated' }),
    ).toHaveAttribute('aria-valuetext', '$600 of $1,000 allocated');
    await expect(
      ballotToggle({ page, title: 'Harbor Reading Room' }),
    ).toBeDisabled();

    await page.getByRole('button', { name: 'Submit my votes' }).click();
    const dialog = page.getByRole('dialog', { name: 'Review your votes' });
    await expect(
      dialog.getByRole('progressbar', { name: 'Budget allocated' }),
    ).toHaveAttribute('aria-valuetext', '$600 of $1,000 allocated');
    await dialog.getByRole('button', { name: 'Submit votes' }).click();
    await expect(dialog).toBeHidden({ timeout: 15_000 });

    const votes = await db
      .select({ proposalId: decisionsVoteProposals.proposalId })
      .from(decisionsVoteProposals)
      .innerJoin(
        decisionsVoteSubmissions,
        eq(
          decisionsVoteSubmissions.id,
          decisionsVoteProposals.voteSubmissionId,
        ),
      )
      .where(eq(decisionsVoteSubmissions.processInstanceId, instance.id));
    expect(votes).toEqual([{ proposalId: bikePath.id }]);
  });
});

/** The schema with edits allowed after submission, so submit skips the confirmation. */
function withEditAfterSubmission(
  schema: DecisionSchemaDefinition,
): DecisionSchemaDefinition {
  const [submissionPhase, ...laterPhases] = schema.phases;
  if (!submissionPhase) {
    throw new Error('The seeded template has no phases');
  }
  return {
    ...schema,
    phases: [
      {
        ...submissionPhase,
        rules: {
          ...submissionPhase.rules,
          proposals: { ...submissionPhase.rules.proposals, edit: true },
        },
      },
      ...laterPhases,
    ],
  };
}

function paragraphDocument(text: string) {
  return {
    type: 'doc',
    content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
  };
}

function ballotToggle({ page, title }: { page: Page; title: string }) {
  return page
    .getByRole('button', { name: /select proposal/i })
    .filter({ hasText: title })
    .getByRole('checkbox');
}

async function getProposalStatus(proposalId: string) {
  const [proposal] = await db
    .select({ status: proposals.status })
    .from(proposals)
    .where(eq(proposals.id, proposalId));
  return proposal?.status;
}

/** The stored `fragments_json`, serialized so a poll can look for a substring. */
async function getStoredFragmentsJson(name: string): Promise<string | null> {
  const [document] = await db
    .select({ fragmentsJson: collaborationDocuments.fragmentsJson })
    .from(collaborationDocuments)
    .where(eq(collaborationDocuments.name, name));
  return document ? JSON.stringify(document.fragmentsJson) : null;
}
