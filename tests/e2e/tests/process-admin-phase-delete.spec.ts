import type { DecisionSchemaDefinition } from '@op/common';
import {
  type CreateOrganizationResult,
  createDecisionInstance,
  getSeededTemplate,
} from '@op/common/testing/data';
import type { Page } from '@playwright/test';

import { expect, test } from '../fixtures/index.js';

const voting = {
  proposals: { submit: false },
  voting: { submit: true },
  advancement: { method: 'manual' as const },
};

// Pitch round is the only submission phase, so Refine develops its proposals.
const schema = {
  id: 'phase-delete-e2e',
  version: '1.0.0',
  name: 'Phase Delete E2E',
  description: 'Two settled phases, three upcoming phases, results last.',
  phases: [
    {
      id: 'warm-up',
      name: 'Warm-up vote',
      description: 'A first vote.',
      rules: voting,
    },
    {
      id: 'shortlist',
      name: 'Shortlist',
      description: 'Members vote on a shortlist.',
      rules: voting,
    },
    {
      id: 'pitch',
      name: 'Pitch round',
      description: 'Members submit proposals.',
      rules: {
        proposals: { submit: true },
        voting: { submit: false },
        advancement: { method: 'manual' as const },
      },
    },
    {
      id: 'refine',
      name: 'Refine',
      description: 'Authors develop their proposals.',
      rules: {
        proposals: { submit: false, develop: true },
        voting: { submit: false },
        advancement: { method: 'manual' as const },
      },
    },
    {
      id: 'community-vote',
      name: 'Community vote',
      description: 'Members vote on the finalists.',
      rules: voting,
    },
    {
      id: 'results',
      name: 'Results',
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

test.describe('Process admin phase delete', () => {
  test('a settled phase of a launched process cannot be deleted, and Delete says why', async ({
    authenticatedPage: page,
    org,
  }) => {
    const { phasePath } = await seedDecision(org);

    for (const phaseId of ['warm-up', 'shortlist']) {
      await page.goto(phasePath(phaseId), { waitUntil: 'domcontentloaded' });

      await expectDeleteExplained(
        page,
        "The process has already reached this phase, so it can't be deleted.",
      );
    }
  });

  test('an upcoming phase can be deleted', async ({
    authenticatedPage: page,
    org,
  }) => {
    const { instance, phasePath } = await seedDecision(org);

    await page.goto(phasePath('community-vote'), {
      waitUntil: 'domcontentloaded',
    });

    const deleteButton = deletePhaseButton(page);
    await expect(deleteButton).toBeEnabled({ timeout: 15_000 });
    await deleteButton.click();

    const confirm = page.getByRole('alertdialog', {
      name: 'Delete “Community vote”?',
    });
    await expect(confirm).toBeVisible();
    await confirm.getByRole('button', { name: 'Delete phase' }).click();

    await expect(page.getByText('Phase deleted.')).toBeVisible();
    await expect(page).toHaveURL(`/en/decisions/${instance.slug}/manage`);
    await expect(
      page.getByRole('heading', { name: 'Process Overview', level: 2 }),
    ).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText('Refine', { exact: true })).toBeVisible();
    await expect(page.getByText('Community vote', { exact: true })).toHaveCount(
      0,
    );
  });

  test('the only submission phase a Develop phase depends on cannot be deleted, and Delete names that phase', async ({
    authenticatedPage: page,
    org,
  }) => {
    const { phasePath } = await seedDecision(org);

    await page.goto(phasePath('pitch'), { waitUntil: 'domcontentloaded' });

    await expectDeleteExplained(
      page,
      'Participants submit proposals in this phase, and Refine develops them. Delete that phase first.',
    );
  });
});

async function expectDeleteExplained(page: Page, reason: string) {
  const deleteButton = deletePhaseButton(page);
  await expect(deleteButton).toBeEnabled({ timeout: 15_000 });
  await deleteButton.click();

  const dialog = page.getByRole('alertdialog', {
    name: "This phase can't be deleted",
  });
  await expect(dialog).toBeVisible();
  await expect(dialog).toHaveAccessibleDescription(reason);
  await expect(
    dialog.getByRole('button', { name: 'Delete phase' }),
  ).toHaveCount(0);

  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(dialog).toBeHidden();
  await expect(deleteButton).toBeFocused();
}

async function seedDecision(org: CreateOrganizationResult) {
  const template = await getSeededTemplate();
  const instance = await createDecisionInstance({
    processId: template.id,
    ownerProfileId: org.organizationProfile.id,
    authUserId: org.adminUser.authUserId,
    email: org.adminUser.email,
    schema,
    currentStateId: 'shortlist',
    storePhaseRows: true,
  });

  const phasePath = (phaseId: string) => {
    const phaseSlug = instance.phaseSlugs[phaseId];
    if (!phaseSlug) {
      throw new Error(`No stored phase ${phaseId}`);
    }
    return `/en/decisions/${instance.slug}/manage/phase/${phaseSlug}`;
  };

  return { instance, phasePath };
}

function deletePhaseButton(page: Page) {
  return page.getByRole('button', { name: 'Delete this phase' });
}
