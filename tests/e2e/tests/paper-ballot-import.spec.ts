import type { DecisionSchemaDefinition } from '@op/common';
import {
  createDecisionInstance,
  createProposal,
  getSeededTemplate,
} from '@op/common/testing/data';
import { ProposalStatus, decisionExternalBallotBatches } from '@op/db/schema';
import { db } from '@op/db/test';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { expect, test } from '../fixtures/index.js';

// A scan of a filled sheet numbered 000127, from the ballot reader's fixtures.
const BALLOT_PHOTO = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../fixtures/paper-ballot.png',
);

/** A voting phase that takes paper ballots back, then results. */
const paperBallotSchema = {
  id: 'test-paper-ballots',
  version: '1.0.0',
  name: 'Test Paper Ballots Schema',
  description: 'A voting phase that takes paper ballots',
  phases: [
    {
      id: 'voting',
      name: 'Voting',
      description: 'Members vote, on the web or on paper.',
      rules: {
        proposals: { submit: false },
        voting: { submit: true, maxVotesPerMember: 2, externalBallots: true },
        advancement: { method: 'manual' as const },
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

const TITLES = ['Riverside Bike Path', 'Harbor Reading Room'];

test.describe('Paper ballot import', () => {
  test('an admin uploads a photo of a ballot, sees it in the upload, and reopens the unfinished upload', async ({
    authenticatedPage: page,
    org,
  }) => {
    const template = await getSeededTemplate();
    const { instance, slug, name } = await createDecisionInstance({
      processId: template.id,
      ownerProfileId: org.organizationProfile.id,
      authUserId: org.adminUser.authUserId,
      email: org.adminUser.email,
      schema: paperBallotSchema,
    });
    const proposals = [];
    for (const title of TITLES) {
      proposals.push(
        await createProposal({
          processInstanceId: instance.id,
          submittedByProfileId: org.organizationProfile.id,
          status: ProposalStatus.SUBMITTED,
          proposalData: { title, description: `<p>${title} details.</p>` },
        }),
      );
    }
    // Sheets 000101 to 000200 printed, so the photo's sheet is one of them.
    await db.insert(decisionExternalBallotBatches).values({
      processInstanceId: instance.id,
      phaseId: 'voting',
      locale: 'en',
      firstBallotNumber: 101,
      lastBallotNumber: 200,
      snapshot: {
        decisionName: name,
        categoryName: null,
        isRanked: false,
        rankCount: 2,
        rankPoints: null,
        budget: null,
        voterBudget: null,
        proposals: proposals.map((proposal, index) => ({
          id: proposal.id,
          shortCode: index + 1,
          title: TITLES[index] ?? '',
          cost: null,
        })),
      },
    });

    await page.goto(`/en/decisions/${slug}/current`, {
      waitUntil: 'domcontentloaded',
    });
    await expect(page.getByRole('heading', { name, level: 2 })).toBeVisible({
      timeout: 30_000,
    });

    await page.getByRole('button', { name: 'Add paper ballots' }).click();

    const chooseDialog = page.getByRole('dialog', {
      name: 'Add paper ballots',
    });
    await expect(
      chooseDialog.getByRole('button', { name: /Take a photo/ }),
    ).toBeVisible();

    const fileChooser = page.waitForEvent('filechooser');
    await chooseDialog.getByRole('button', { name: /Choose photos/ }).click();
    await (await fileChooser).setFiles(BALLOT_PHOTO);

    // A photo from the library opens the list of the upload.
    const uploadDialog = page.getByRole('dialog', {
      name: 'Add paper ballots',
    });
    await expect(
      uploadDialog.getByRole('tablist', { name: 'Ballots in this upload' }),
    ).toBeVisible({ timeout: 15_000 });
    // Still being read, or read: the reading workflow runs only where an
    // Inngest dev server has the e2e app's functions.
    await expect(
      uploadDialog.getByText(/^(Reading 0 of 1 ballot|1 ballot, .+)$/),
    ).toBeVisible({ timeout: 15_000 });
    await expect(uploadDialog.getByRole('tab', { name: /^All/ })).toContainText(
      '1',
    );
    await expect(uploadDialog.getByRole('table').getByRole('row')).toHaveCount(
      2,
    );

    await page.keyboard.press('Escape');
    await expect(uploadDialog).toBeHidden();

    // The upload is unfinished, so the button reopens it at its list.
    await page.getByRole('button', { name: 'Add paper ballots' }).click();
    await expect(
      uploadDialog.getByRole('tablist', { name: 'Ballots in this upload' }),
    ).toBeVisible();
    await expect(
      uploadDialog.getByRole('button', { name: /Take a photo/ }),
    ).toHaveCount(0);
    await expect(uploadDialog.getByRole('table').getByRole('row')).toHaveCount(
      2,
    );

    await page.keyboard.press('Escape');
    await expect(uploadDialog).toBeHidden();

    // The tab shows what is counted, and what was printed.
    await page.getByRole('tab', { name: 'Paper ballots' }).click();
    const views = page.getByRole('group', { name: 'Show paper ballots' });
    await expect(views.getByRole('button', { name: 'Counted' })).toBeVisible();
    await expect(page.getByText('0 paper ballots counted')).toBeVisible();

    await views.getByRole('button', { name: 'Printed' }).click();
    await expect(page.getByText('Sheets 000101 to 000200')).toBeVisible();
    await expect(page.getByText('0 of 100 counted')).toBeVisible();
  });
});
