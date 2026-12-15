import type { DecisionSchemaDefinition } from '@op/common';
import {
  createDecisionInstance,
  createProposal,
  getSeededTemplate,
} from '@op/common/testing/data';
import {
  ProposalStatus,
  decisionTransitionProposals,
  processInstances,
  proposalHistory,
  proposals as proposalsTable,
  stateTransitionHistory,
} from '@op/db/schema';
import { db, eq, inArray } from '@op/db/test';

import { expect, requestOldDecisionPage, test } from '../fixtures/index.js';

type PhaseDefinition = DecisionSchemaDefinition['phases'][number];

/**
 * The phases both schemas below share. Named separately so the review branch's
 * rules — the part these specs actually depend on — exist in exactly one place.
 *
 * Mirrors what the simple voting template produces post-`d89a46a31`: every
 * transition is `manual`, and `review` exposes `proposals.review === true` so
 * DecisionStateRouter can detect the ReviewSelection branch.
 */
const submissionPhase: PhaseDefinition = {
  id: 'submission',
  name: 'Submission',
  rules: {
    proposals: { submit: true },
    voting: { submit: false },
    advancement: { method: 'manual', needsApproval: false },
  },
  // Pass-all so submission→review carries every submitted proposal forward.
  selectionPipeline: { version: '1.0.0', blocks: [] },
};

const reviewPhase: PhaseDefinition = {
  id: 'review',
  name: 'Review & Shortlist',
  rules: {
    proposals: { submit: false, review: true },
    voting: { submit: false },
    // Needs approval, so the empty selection waits for the admin.
    advancement: { method: 'manual' },
  },
  // `limit: 0` forces a pass-none result on review's outbound transition so the
  // new inbound transition is empty, which is exactly the state
  // ReviewSelectionPage exists to recover from. Mirrors the
  // `decision-manual-selection.spec.ts` shortcut. Once the recently-merged
  // pass-none default lands in this branch, this can simply be omitted.
  selectionPipeline: {
    version: '1.0.0',
    blocks: [{ id: 'zero', type: 'limit', count: 0 }],
  },
};

const votingPhase: PhaseDefinition = {
  id: 'voting',
  name: 'Voting',
  rules: {
    proposals: { submit: false },
    voting: { submit: true },
    advancement: { method: 'manual' },
  },
};

const resultsPhase: PhaseDefinition = {
  id: 'results',
  name: 'Results',
  rules: {
    proposals: { submit: false },
    voting: { submit: false },
    advancement: { method: 'manual' },
  },
};

/**
 * `results` trails `voting` only to keep `voting` intermediate. Publishing is
 * gated on `isLastPhase`, so without a phase after it the review→voting
 * selection below would publish results and raise the notification composer —
 * see `reviewToResultsSchema` for that case.
 */
const reviewToVotingSchema: DecisionSchemaDefinition = {
  id: 'test-review-selection',
  version: '1.0.0',
  name: 'Review Selection Test Schema',
  description:
    'Submission → Review (review enabled) → Voting → Results; manual transitions; pass-none defaults.',
  phases: [submissionPhase, reviewPhase, votingPhase, resultsPhase],
};

/**
 * The same review branch without `voting`, so `results` follows `review`
 * directly and confirming the selection publishes. This is the shape the
 * notification composer has to reach: the previous phase is a review phase,
 * which used to route past the composer entirely.
 */
const reviewToResultsSchema: DecisionSchemaDefinition = {
  id: 'test-review-selection-results',
  version: '1.0.0',
  name: 'Review-to-Results Selection Test Schema',
  description:
    'Submission → Review (review enabled) → Results; results is last, so selection publishes.',
  phases: [submissionPhase, reviewPhase, resultsPhase],
};

type SeedOrg = {
  organizationProfile: { id: string };
  adminUser: { authUserId: string; email: string };
};

/**
 * Seeds an instance currently on the `review` phase with proposals already
 * attached to the submission→review transition (so they're in review's pool).
 * The review→voting transition is intentionally absent — the test drives the
 * stepper to create it via `transitionFromPhase`.
 */
async function seedOnReviewPhase(
  org: SeedOrg,
  titles: string[],
  schema: DecisionSchemaDefinition = reviewToVotingSchema,
) {
  const template = await getSeededTemplate();
  const instance = await createDecisionInstance({
    processId: template.id,
    ownerProfileId: org.organizationProfile.id,
    authUserId: org.adminUser.authUserId,
    email: org.adminUser.email,
    schema,
  });

  // Insert as DRAFT then update to SUBMITTED so the proposalHistory trigger
  // (AFTER UPDATE only) writes the snapshot rows that decisionTransitionProposals
  // foreign-keys against.
  const proposals = await Promise.all(
    titles.map((title) =>
      createProposal({
        processInstanceId: instance.instance.id,
        submittedByProfileId: org.organizationProfile.id,
        authUserId: org.adminUser.authUserId,
        email: org.adminUser.email,
        proposalData: { title },
        status: ProposalStatus.DRAFT,
      }),
    ),
  );

  const proposalIds = proposals.map((p) => p.id);
  await db
    .update(proposalsTable)
    .set({ status: ProposalStatus.SUBMITTED })
    .where(inArray(proposalsTable.id, proposalIds));

  // Park the instance on `review`.
  await db
    .update(processInstances)
    .set({ currentStateId: 'review' })
    .where(eq(processInstances.id, instance.instance.id));

  // submission→review: stamp every proposal so they're in review's pool.
  const [reviewTransition] = await db
    .insert(stateTransitionHistory)
    .values({
      processInstanceId: instance.instance.id,
      fromStateId: 'submission',
      toStateId: 'review',
      transitionData: {},
      selectionConfirmedAt: new Date(),
    })
    .returning();
  if (!reviewTransition) {
    throw new Error('Failed to seed submission→review transition');
  }

  const historyRows = await db
    .select({ id: proposalHistory.id, historyId: proposalHistory.historyId })
    .from(proposalHistory)
    .where(inArray(proposalHistory.id, proposalIds));

  await db.insert(decisionTransitionProposals).values(
    historyRows.map((row) => ({
      processInstanceId: instance.instance.id,
      transitionHistoryId: reviewTransition.id,
      proposalId: row.id,
      proposalHistoryId: row.historyId,
    })),
  );

  return { instance, proposals };
}

test.describe('Decision Review Selection — review → voting flow', () => {
  test('admin advances from review via stepper, then shortlists into voting', async ({
    authenticatedPage,
    org,
  }) => {
    const { instance, proposals } = await seedOnReviewPhase(org, [
      'Proposal Alpha',
      'Proposal Beta',
      'Proposal Gamma',
    ]);
    const [alpha, beta] = proposals;

    await authenticatedPage.goto(`/en/decisions/${instance.slug}/current`, {
      waitUntil: 'networkidle',
    });

    // ── 1. Currently on Review: admin sees ReviewPage, *not* ReviewSelectionPage.
    // The "Overall recommendation" column header is unique to ReviewSelectionTable;
    // its absence here is a tombstone for the routing fork.
    await expect(
      authenticatedPage.getByRole('columnheader', {
        name: 'Overall recommendation',
      }),
    ).not.toBeVisible();

    // ── 2. Advance to Voting via the overview's PhaseTimeline. #1458 moved
    // phase advancement off the sticky stepper, so the test crosses over to
    // the overview tab to click the next phase's Advance button, then
    // returns to /current for the new phase's UI.
    await requestOldDecisionPage(authenticatedPage);
    await authenticatedPage.goto(`/en/decisions/${instance.slug}`, {
      waitUntil: 'networkidle',
    });
    await authenticatedPage
      .getByRole('button', { name: 'Advance' })
      .first()
      .click();

    // ── 3. Confirm the advance in the modal.
    const advanceDialog = authenticatedPage
      .getByRole('alertdialog')
      .and(authenticatedPage.locator(':not([data-slot="toast"])'));
    await expect(advanceDialog).toBeVisible();
    await expect(advanceDialog.getByText('Advance to Voting?')).toBeVisible();
    await advanceDialog.getByRole('button', { name: 'Advance Phase' }).click();
    // Wait for the transition mutation to finish (the modal closes onSuccess)
    // before navigating, so /current renders the new phase's UI.
    await expect(advanceDialog).not.toBeVisible({ timeout: 15_000 });
    await authenticatedPage.goto(`/en/decisions/${instance.slug}/current`, {
      waitUntil: 'networkidle',
    });

    // ── 4. Phase transition fires `transitionFromPhase`. Once it lands the
    // page re-fetches, `selectionsAreConfirmed` flips to false (review→voting
    // inbound transition is empty), and DecisionStateRouter routes to
    // ReviewSelectionPage. The "Overall recommendation" header is the cleanest
    // signal that the new branch mounted.
    await expect(
      authenticatedPage.getByRole('columnheader', {
        name: 'Overall recommendation',
      }),
    ).toBeVisible({ timeout: 15_000 });

    // The transition row exists in the DB with the manual-trigger marker.
    const [createdVotingTransition] = await db
      .select()
      .from(stateTransitionHistory)
      .where(eq(stateTransitionHistory.processInstanceId, instance.instance.id))
      .orderBy(stateTransitionHistory.transitionedAt);
    // (Ordered ascending — pull the most recent row separately.)
    const votingHistory = await db
      .select()
      .from(stateTransitionHistory)
      .where(
        eq(stateTransitionHistory.processInstanceId, instance.instance.id),
      );
    const votingTransition = votingHistory.find(
      (r) => r.fromStateId === 'review' && r.toStateId === 'voting',
    );
    expect(createdVotingTransition).toBeDefined();
    expect(votingTransition).toBeDefined();

    // ── 5. Continue with the selection flow.
    const confirmButton = authenticatedPage.getByRole('button', {
      name: 'Confirm selections',
    });
    await expect(confirmButton).toBeVisible();
    await expect(confirmButton).toBeEnabled(); // confirming nothing is allowed

    await authenticatedPage
      .getByRole('button', { name: 'Advance Proposal Alpha' })
      .click();
    await authenticatedPage
      .getByRole('button', { name: 'Advance Proposal Beta' })
      .click();

    await expect(
      authenticatedPage.getByText('2 proposals selected'),
    ).toBeVisible();
    await expect(confirmButton).toBeEnabled();

    await confirmButton.click();
    const confirmDialog = authenticatedPage.getByRole('dialog', {
      name: /^Advance to /,
    });
    await expect(confirmDialog).toBeVisible();

    await confirmDialog.getByRole('button', { name: 'Send & advance' }).click();
    await expect(confirmDialog).not.toBeVisible({ timeout: 15_000 });

    // ── 6. submitManualSelection stamps the empty review→voting transition
    // with the chosen proposals and a manualSelection audit.
    const joinRows = await db
      .select()
      .from(decisionTransitionProposals)
      .where(
        eq(
          decisionTransitionProposals.transitionHistoryId,
          votingTransition!.id,
        ),
      );
    expect(joinRows.map((r) => r.proposalId).sort()).toEqual(
      [alpha!.id, beta!.id].sort(),
    );

    const [updated] = await db
      .select()
      .from(stateTransitionHistory)
      .where(eq(stateTransitionHistory.id, votingTransition!.id));
    const manualSelection = (
      updated?.transitionData as {
        manualSelection?: {
          byProfileId?: string;
          at?: string;
          resultNotifications?: unknown;
        };
      } | null
    )?.manualSelection;
    expect(manualSelection?.byProfileId).toBeTruthy();
    expect(manualSelection?.at).toBeTruthy();
    expect(manualSelection?.resultNotifications).toBeTruthy();

    // ── 7. After confirming, selectionsAreConfirmed flips back to true and
    // ReviewSelectionPage no longer renders.
    await authenticatedPage.reload({ waitUntil: 'networkidle' });
    await expect(
      authenticatedPage.getByRole('columnheader', {
        name: 'Overall recommendation',
      }),
    ).not.toBeVisible();
  });

  // Per-proposal Review Summary has its own sticky footer with an
  // "Advance proposal" CTA that writes into the same persisted draft the
  // parent ReviewSelectionList reads. This is the contract: toggle on the
  // detail page, walk back to the list, see the row reflect the selection.
  test('selecting a proposal from its review summary footer propagates back to the parent list', async ({
    authenticatedPage: page,
    org,
  }) => {
    const { instance } = await seedOnReviewPhase(org, [
      'Proposal Alpha',
      'Proposal Beta',
    ]);

    // Drive the instance into the review→voting selection state via the
    // overview's PhaseTimeline (post-#1458; the sticky stepper that owned the
    // "Start Voting" button is hidden in the new layout). Once the advance
    // lands, ReviewSelectionList renders on /current and the proposal title
    // links navigate to the per-proposal Review Summary.
    await requestOldDecisionPage(page);
    await page.goto(`/en/decisions/${instance.slug}`, {
      waitUntil: 'networkidle',
    });
    await page.getByRole('button', { name: 'Advance' }).first().click();
    const advanceDialog = page
      .getByRole('alertdialog')
      .and(page.locator(':not([data-slot="toast"])'));
    await advanceDialog.getByRole('button', { name: 'Advance Phase' }).click();
    await expect(advanceDialog).not.toBeVisible({ timeout: 15_000 });
    await page.goto(`/en/decisions/${instance.slug}/current`, {
      waitUntil: 'networkidle',
    });

    await expect(
      page.getByRole('columnheader', { name: 'Overall recommendation' }),
    ).toBeVisible({ timeout: 15_000 });

    // Sanity: footer starts at zero before any cross-page selection.
    await expect(page.getByText('0 proposals selected')).toBeVisible();

    // The proposal title is rendered as a link to the review summary.
    // `exact: true` keeps this from matching the row's "Advance Proposal
    // Alpha" toggle button, which contains the same accessible name as a
    // substring.
    await page
      .getByRole('link', { name: 'Proposal Alpha', exact: true })
      .click();
    await page.waitForURL(/\/proposal\/.*\/reviews$/, { timeout: 15_000 });

    // Footer "Advance proposal" CTA is the unselected state. `exact: true`
    // disambiguates from the per-row "Advance Proposal Alpha" toggles, which
    // would otherwise match by substring.
    const advanceButton = page.getByRole('button', {
      name: 'Advance proposal',
      exact: true,
    });
    await expect(advanceButton).toBeVisible({ timeout: 15_000 });
    await advanceButton.click();

    // Same button flips to "Advancing proposal" + count picks up the entry.
    // This page's footer is `ReviewSummaryAdvanceFooter`, which still counts
    // "advancing" — the parent list's footer is the one that says "selected".
    await expect(
      page.getByRole('button', { name: 'Advancing proposal', exact: true }),
    ).toBeVisible();
    await expect(page.getByText('1 proposal advancing')).toBeVisible();

    // Walk back to the parent list. The list should reflect the selection
    // that was just made on the detail page — this is what the persisted
    // draft buys us across the navigation boundary.
    await page.getByRole('link', { name: 'Back', exact: true }).click();
    await expect(page).toHaveURL(
      new RegExp(`/decisions/${instance.slug}/current$`),
      { timeout: 10_000 },
    );

    // Row toggle aria-label flips to "Don't advance ..." once selected.
    await expect(
      page.getByRole('button', { name: "Don't advance Proposal Alpha" }),
    ).toBeVisible({ timeout: 15_000 });
    // The other proposal stays unselected.
    await expect(
      page.getByRole('button', { name: 'Advance Proposal Beta' }),
    ).toBeVisible();
    // Footer count + Confirm CTA reflect the persisted draft.
    await expect(page.getByText('1 proposal selected')).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Confirm selections' }),
    ).toBeEnabled();
  });
});

test.describe('Decision Review Selection — review → results flow', () => {
  // The composer used to be unreachable from here: the router sends a review
  // predecessor to ReviewSelectionPage, and only the sibling final-phase page
  // carried the notification footer. What this test pins is that the fix is
  // additive — the review aggregates an admin picks winners from survive
  // alongside the publish footer. The composer itself, and the publish it
  // drives, are covered for every predecessor kind in
  // `decision-results-notifications.spec.ts`.
  test('keeps the review aggregates table when the results footer takes over', async ({
    authenticatedPage: page,
    org,
  }) => {
    const { instance } = await seedOnReviewPhase(
      org,
      ['Proposal Alpha', 'Proposal Beta'],
      reviewToResultsSchema,
    );

    await requestOldDecisionPage(page);
    await page.goto(`/en/decisions/${instance.slug}`, {
      waitUntil: 'networkidle',
    });
    await page.getByRole('button', { name: 'Advance' }).first().click();
    const advanceDialog = page
      .getByRole('alertdialog')
      .and(page.locator(':not([data-slot="toast"])'));
    await advanceDialog.getByRole('button', { name: 'Advance Phase' }).click();
    await expect(advanceDialog).not.toBeVisible({ timeout: 15_000 });
    await page.goto(`/en/decisions/${instance.slug}/current`, {
      waitUntil: 'networkidle',
    });

    // Still ReviewSelectionPage: the aggregates column is unique to its table.
    await expect(
      page.getByRole('columnheader', { name: 'Overall recommendation' }),
    ).toBeVisible({ timeout: 15_000 });

    // ...but the footer publishes rather than advances, and the hero agrees.
    await expect(
      page.getByRole('button', { name: 'Confirm winning proposals' }),
    ).toBeVisible();
    await expect(page.getByText('Confirm the winning proposals')).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Confirm selections' }),
    ).not.toBeVisible();
  });
});
