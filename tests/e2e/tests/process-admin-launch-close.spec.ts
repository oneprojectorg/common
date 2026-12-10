import type { DecisionSchemaDefinition } from '@op/common';
import {
  createDecisionInstance,
  getSeededTemplate,
} from '@op/common/testing/data';
import { ProcessStatus } from '@op/db/schema';

import { expect, test } from '../fixtures/index.js';

// The first phase takes no proposals and no reviews, so it is ready to launch with only its dates.
const schema = {
  id: 'launch-close-e2e',
  version: '1.0.0',
  name: 'Launch Close E2E',
  description: 'An announcement phase, then results.',
  phases: [
    {
      id: 'announce',
      name: 'Announce',
      description: 'The process is announced.',
      rules: {
        proposals: { submit: false },
        voting: { submit: false },
        advancement: { method: 'manual' as const },
      },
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

const MIN_FADE_MS = 120;
const MIN_STEPS = 3;

interface Sample {
  time: number;
  popup: number | null;
  backdrop: number | null;
}

declare global {
  interface Window {
    launchClose?: { samples: Sample[]; isRunning: boolean };
  }
}

test.use({
  viewport: { width: 1280, height: 900 },
  // The config reduces motion for every test; this one measures the motion itself.
  contextOptions: { reducedMotion: 'no-preference' },
});

test.describe('Process admin launch dialog', () => {
  test('the success dialog fades out when the admin goes to the live process', async ({
    authenticatedPage: page,
    org,
  }) => {
    test.setTimeout(60_000);
    const template = await getSeededTemplate();
    const instance = await createDecisionInstance({
      processId: template.id,
      ownerProfileId: org.organizationProfile.id,
      authUserId: org.adminUser.authUserId,
      email: org.adminUser.email,
      schema,
      status: ProcessStatus.DRAFT,
      storePhaseRows: true,
    });

    await page.goto(`/en/decisions/${instance.slug}`, {
      waitUntil: 'domcontentloaded',
    });
    const trigger = page.getByRole('button', { name: 'Launch process' });
    await expect(trigger).toBeEnabled({ timeout: 15_000 });
    await trigger.click();
    const dialog = page.getByRole('dialog', { name: 'Launch process' });
    await dialog.getByRole('button', { name: 'Launch', exact: true }).click();
    const live = page.getByRole('dialog', { name: 'Your process is live' });
    await expect(live).toBeVisible({ timeout: 15_000 });
    const go = live.getByRole('button', { name: 'Go to your live process' });
    await expect(go).toBeVisible();
    // Let the success step's entrance finish, so the first sample is the dialog at rest.
    await page.waitForTimeout(1500);

    await page.evaluate(() => {
      const samples: Sample[] = [];
      const state = { samples, isRunning: true };
      window.launchClose = state;
      const opacityOf = (selector: string) => {
        const element = document.querySelector(selector);
        return element ? Number(getComputedStyle(element).opacity) : null;
      };
      let start: number | null = null;
      const sample = () => {
        start ??= performance.now();
        const popup = opacityOf('[data-slot="dialog-content"]');
        const backdrop = opacityOf('[data-slot="dialog-overlay"]');
        samples.push({
          time: Math.round(performance.now() - start),
          popup,
          backdrop,
        });
        const isGone = popup === null && backdrop === null;
        if (state.isRunning && !isGone && performance.now() - start < 3000) {
          requestAnimationFrame(sample);
        }
      };
      document.addEventListener('click', () => requestAnimationFrame(sample), {
        capture: true,
        once: true,
      });
    });

    await go.click();
    await expect(page.locator('[data-slot="dialog-content"]')).toHaveCount(0, {
      timeout: 5000,
    });
    await page.waitForTimeout(300);

    const samples = await page.evaluate(() => {
      if (!window.launchClose) {
        return [];
      }
      window.launchClose.isRunning = false;
      return window.launchClose.samples;
    });

    const format = (value: number | null) =>
      value === null ? 'gone' : value.toFixed(2);
    // Printed so the CI log shows the fade the browser drew.
    process.stdout.write(
      `launch dialog close:\n${samples
        .map(
          ({ time, popup, backdrop }) =>
            `${time}ms popup ${format(popup)} backdrop ${format(backdrop)}`,
        )
        .join('\n')}\n`,
    );

    for (const part of ['popup', 'backdrop'] as const) {
      const fading = samples.filter(({ [part]: opacity }) => {
        return opacity !== null && opacity > 0.02 && opacity < 0.98;
      });
      expect(
        new Set(fading.map(({ [part]: opacity }) => opacity?.toFixed(2))).size,
        `distinct ${part} opacities while it fades`,
      ).toBeGreaterThanOrEqual(MIN_STEPS);
      expect(
        (fading.at(-1)?.time ?? 0) - (fading[0]?.time ?? 0),
        `how long the ${part} fade lasts`,
      ).toBeGreaterThanOrEqual(MIN_FADE_MS);
    }
  });
});
