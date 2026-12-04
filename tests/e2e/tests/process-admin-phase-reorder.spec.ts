import type { DecisionSchemaDefinition } from '@op/common';
import {
  type CreateOrganizationResult,
  createDecisionInstance,
  getSeededTemplate,
} from '@op/common/testing/data';
import { ProcessStatus } from '@op/db/schema';
import type { Page } from '@playwright/test';

import { expect, test } from '../fixtures/index.js';

const GATHER = 'Gather ideas';
const SHORTLIST = 'Shortlist';
const COMMUNITY_VOTE = 'Community vote';
const FINAL_VOTE = 'Final vote';
const RESULTS = 'Results';
const PHASE_NAMES = [GATHER, SHORTLIST, COMMUNITY_VOTE, FINAL_VOTE, RESULTS];

const schema = {
  id: 'phase-reorder-e2e',
  version: '1.0.0',
  name: 'Phase Reorder E2E',
  description: 'Five phases: two settled, two upcoming, results last.',
  phases: [
    {
      id: 'gather',
      name: GATHER,
      description: 'Members submit proposals.',
      rules: {
        proposals: { submit: true },
        voting: { submit: false },
        advancement: { method: 'manual' as const },
      },
    },
    {
      id: 'shortlist',
      name: SHORTLIST,
      description: 'Members vote on a shortlist.',
      rules: {
        proposals: { submit: false },
        voting: { submit: true },
        advancement: { method: 'manual' as const },
      },
    },
    {
      id: 'community-vote',
      name: COMMUNITY_VOTE,
      description: 'Members vote on the shortlist.',
      rules: {
        proposals: { submit: false },
        voting: { submit: true },
        advancement: { method: 'manual' as const },
      },
    },
    {
      id: 'final-vote',
      name: FINAL_VOTE,
      description: 'Members vote on the finalists.',
      rules: {
        proposals: { submit: false },
        voting: { submit: true },
        advancement: { method: 'manual' as const },
      },
    },
    {
      id: 'results',
      name: RESULTS,
      description: 'The winning proposals.',
      rules: {
        proposals: { submit: false },
        voting: { submit: false },
        advancement: { method: 'manual' as const },
      },
    },
  ],
} satisfies DecisionSchemaDefinition;

test.use({ viewport: { width: 1440, height: 900 } });

test.describe('Process admin phase reorder', () => {
  test('a launched process offers drag handles on its upcoming phases only', async ({
    authenticatedPage: page,
    org,
  }) => {
    const { managePath } = await seedDecision({
      org,
      currentStateId: 'shortlist',
    });

    await openPhaseEditing(page, managePath);

    await expect(moveHandle(page, COMMUNITY_VOTE)).toBeVisible();
    await expect(moveHandle(page, FINAL_VOTE)).toBeVisible();
    await expect(moveHandle(page, GATHER)).toHaveCount(0);
    await expect(moveHandle(page, SHORTLIST)).toHaveCount(0);
    await expect(moveHandle(page, RESULTS)).toHaveCount(0);
  });

  test('an upcoming phase moved with the keyboard keeps its new place after a reload, and the settled phases stay put', async ({
    authenticatedPage: page,
    org,
  }) => {
    test.setTimeout(90_000);

    const { managePath } = await seedDecision({
      org,
      currentStateId: 'shortlist',
    });

    await openPhaseEditing(page, managePath);
    await expect.poll(() => readPhaseOrder(page)).toEqual(PHASE_NAMES);

    await moveUpOne(page, FINAL_VOTE, 4);

    // The seeded phases run back to back, so the move reflows their dates.
    const datesDialog = page.getByRole('dialog', {
      name: `Moving ${FINAL_VOTE} shifts phase dates`,
    });
    await expect(datesDialog).toBeVisible();
    await datesDialog.getByRole('button', { name: 'Update dates' }).click();
    await expect(page.getByText('Phase order saved')).toBeVisible();

    const moved = [GATHER, SHORTLIST, FINAL_VOTE, COMMUNITY_VOTE, RESULTS];
    await expect.poll(() => readPhaseOrder(page)).toEqual(moved);

    await page.reload({ waitUntil: 'domcontentloaded' });
    await openPhaseEditing(page);
    await expect.poll(() => readPhaseOrder(page)).toEqual(moved);
  });

  test('a move is refused with an explanation when the current phase is missing', async ({
    authenticatedPage: page,
    org,
  }) => {
    const { managePath } = await seedDecision({
      org,
      currentStateId: 'no-such-phase',
    });

    await openPhaseEditing(page, managePath);

    await moveUpOne(page, FINAL_VOTE, 4);

    const refusal = page.getByRole('alertdialog', {
      name: "Phases can't be reordered",
    });
    await expect(refusal).toBeVisible();
    await expect(refusal).toContainText(
      'The current phase is missing. Move the decision to an existing phase first.',
    );
    await refusal.getByRole('button', { name: 'Got it' }).click();
    await expect(refusal).toBeHidden();
    await expect.poll(() => readPhaseOrder(page)).toEqual(PHASE_NAMES);
  });

  test('a draft offers drag handles on every phase but its results phase', async ({
    authenticatedPage: page,
    org,
  }) => {
    const { managePath } = await seedDecision({
      org,
      currentStateId: 'shortlist',
      status: ProcessStatus.DRAFT,
    });

    await page.goto(managePath, { waitUntil: 'domcontentloaded' });

    for (const name of [GATHER, SHORTLIST, COMMUNITY_VOTE, FINAL_VOTE]) {
      await expect(moveHandle(page, name)).toBeVisible({ timeout: 15_000 });
    }
    await expect(moveHandle(page, RESULTS)).toHaveCount(0);
  });
});

async function seedDecision({
  org,
  currentStateId,
  status,
}: {
  org: CreateOrganizationResult;
  currentStateId: string;
  status?: ProcessStatus;
}) {
  const template = await getSeededTemplate();
  const instance = await createDecisionInstance({
    processId: template.id,
    ownerProfileId: org.organizationProfile.id,
    authUserId: org.adminUser.authUserId,
    email: org.adminUser.email,
    schema,
    currentStateId,
    status,
    storePhaseRows: true,
  });

  return { managePath: `/en/decisions/${instance.slug}/manage` };
}

async function openPhaseEditing(page: Page, managePath?: string) {
  if (managePath) {
    await page.goto(managePath, { waitUntil: 'domcontentloaded' });
  }
  const edit = page.getByRole('button', { name: 'Edit phases' });
  await expect(edit).toBeVisible({ timeout: 15_000 });
  await edit.click();
  await expect(page.getByRole('button', { name: 'Done' })).toBeVisible();
}

function moveHandle(page: Page, phaseName: string) {
  return page.getByRole('button', { name: `Move ${phaseName}`, exact: true });
}

// Space picks the phase up, ArrowUp moves it one place, Space drops it. The
// drag library announces each position, and listens for arrows a moment after
// the pick-up, so an ArrowUp it missed is pressed again.
async function moveUpOne(page: Page, phaseName: string, position: number) {
  const announced = (at: number) =>
    page.getByRole('status').filter({
      hasText: `${phaseName} moved to position ${at} of ${PHASE_NAMES.length}.`,
    });

  await moveHandle(page, phaseName).focus();
  await page.keyboard.press('Space');
  await expect(announced(position)).toHaveCount(1);
  await expect(async () => {
    if ((await announced(position - 1).count()) === 0) {
      await page.keyboard.press('ArrowUp');
    }
    await expect(announced(position - 1)).toHaveCount(1, { timeout: 2_000 });
  }).toPass({ timeout: 10_000 });
  await page.keyboard.press('Space');
}

// In editing, every phase card is a link to its editor, in rail order.
async function readPhaseOrder(page: Page): Promise<string[]> {
  const cards = await page
    .getByRole('list', { name: 'Phases, in order' })
    .getByRole('link')
    .allTextContents();

  return cards.map(
    (text) => PHASE_NAMES.find((name) => text.includes(name)) ?? text,
  );
}
