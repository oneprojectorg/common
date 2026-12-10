import type { DecisionSchemaDefinition } from '@op/common';
import {
  createDecisionInstance,
  getSeededTemplate,
} from '@op/common/testing/data';
import { ProcessStatus } from '@op/db/schema';

import { expect, test } from '../fixtures/index.js';

// The first phase takes no proposals and no reviews, so it is ready to launch with only its dates.
const schema = {
  id: 'launch-height-e2e',
  version: '1.0.0',
  name: 'Launch Height E2E',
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

const SETTLE_MS = 1500;
const MIN_EASE_MS = 300;
const MIN_STEPS = 5;
const TOLERANCE_PX = 0.25;

interface Sample {
  time: number;
  height: number;
  isSameNode: boolean;
}

declare global {
  interface Window {
    launchHeight?: { samples: Sample[]; isRunning: boolean };
  }
}

test.use({
  viewport: { width: 1280, height: 900 },
  // The config reduces motion for every test; this one measures the motion itself.
  contextOptions: { reducedMotion: 'no-preference' },
});

test.describe('Process admin launch dialog', () => {
  test('the dialog eases from the form height to the shorter success height', async ({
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
    expect(
      await page.evaluate(
        () => window.matchMedia('(prefers-reduced-motion: reduce)').matches,
      ),
    ).toBe(false);

    const trigger = page.getByRole('button', { name: 'Launch process' });
    await expect(trigger).toBeEnabled({ timeout: 15_000 });
    await trigger.click();
    const dialog = page.getByRole('dialog', { name: 'Launch process' });
    const launch = dialog.getByRole('button', { name: 'Launch', exact: true });
    await expect(launch).toBeEnabled();
    // Let the dialog's own opening finish, so the first sample is the form at rest.
    await page.waitForTimeout(500);

    await page.evaluate(() => {
      const popup = document.querySelector('[data-slot="dialog-content"]');
      const samples: Sample[] = [];
      const start = performance.now();
      const state = { samples, isRunning: true };
      window.launchHeight = state;
      const sample = () => {
        const current = document.querySelector('[data-slot="dialog-content"]');
        samples.push({
          time: Math.round(performance.now() - start),
          height: current?.getBoundingClientRect().height ?? 0,
          isSameNode: current === popup,
        });
        if (state.isRunning) {
          requestAnimationFrame(sample);
        }
      };
      requestAnimationFrame(sample);
    });

    await launch.click();
    await expect(
      page.getByRole('dialog', { name: 'Your process is live' }),
    ).toBeVisible({ timeout: 15_000 });
    await page.waitForTimeout(SETTLE_MS);

    const samples = await page.evaluate(() => {
      if (!window.launchHeight) {
        return [];
      }
      window.launchHeight.isRunning = false;
      return window.launchHeight.samples;
    });

    const first = samples[0]?.height ?? 0;
    const last = samples.at(-1)?.height ?? 0;
    const between = samples.filter(
      ({ height }) =>
        height < first - TOLERANCE_PX && height > last + TOLERANCE_PX,
    );
    const changes = samples.filter(
      (sample, index) =>
        index > 0 &&
        Math.abs(sample.height - (samples[index - 1]?.height ?? 0)) > 0.01,
    );
    // Printed so the CI log shows the curve the browser drew.
    process.stdout.write(
      `launch dialog heights: first ${first}, last ${last}, ${between.length} between over ${
        (between.at(-1)?.time ?? 0) - (between[0]?.time ?? 0)
      }ms\n${changes.map(({ time, height }) => `${time}ms ${height.toFixed(1)}`).join('\n')}\n`,
    );

    expect(
      samples.every(({ isSameNode }) => isSameNode),
      'the popup is one node throughout',
    ).toBe(true);
    expect(last, 'the success step is shorter than the form').toBeLessThan(
      first - TOLERANCE_PX,
    );
    expect(
      new Set(between.map(({ height }) => height.toFixed(1))).size,
      'distinct heights between the form and the success step',
    ).toBeGreaterThanOrEqual(MIN_STEPS);
    expect(
      (between.at(-1)?.time ?? 0) - (between[0]?.time ?? 0),
      'how long the in-between heights last',
    ).toBeGreaterThanOrEqual(MIN_EASE_MS);
  });
});
