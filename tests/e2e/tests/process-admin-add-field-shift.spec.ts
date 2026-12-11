import type { DecisionSchemaDefinition } from '@op/common';
import {
  createDecisionInstance,
  getSeededTemplate,
} from '@op/common/testing/data';
import { ProcessStatus } from '@op/db/schema';
import type { Locator, Page } from '@playwright/test';

import { expect, test } from '../fixtures/index.js';

const schema = {
  id: 'add-field-shift-e2e',
  version: '1.0.0',
  name: 'Add Field Shift E2E',
  description: 'One phase that collects proposals, then results.',
  phases: [
    {
      id: 'collect',
      name: 'Collect',
      description: 'Members submit proposals.',
      rules: {
        proposals: { submit: true },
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

const VIEWPORT_WIDTH = 1280;
// Room left under the form; one new, open field card is far taller.
const SLACK_PX = 40;

test.use({
  viewport: { width: VIEWPORT_WIDTH, height: 900 },
  // Playwright starts headless Chromium with scrollbars hidden, which would hide the shift.
  launchOptions: { ignoreDefaultArgs: ['--hide-scrollbars'] },
});

test.describe('Process admin add field', () => {
  test('adding a field that makes the phase page scroll does not move the page sideways', async ({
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
    const phaseSlug = instance.phaseSlugs.collect;
    if (!phaseSlug) {
      throw new Error('No stored phase collect');
    }

    await page.goto(`/en/decisions/${instance.slug}/phase/${phaseSlug}`, {
      waitUntil: 'domcontentloaded',
    });

    const addField = page.getByRole('button', { name: 'Add a field' });
    await expect(addField).toBeEnabled({ timeout: 15_000 });

    const scrollbarWidth = await getClassicScrollbarWidth(page);
    if (process.env.CI) {
      expect(
        scrollbarWidth,
        'CI must draw classic scrollbars, or this test proves nothing',
      ).toBeGreaterThan(0);
    }
    test.skip(
      scrollbarWidth === 0,
      'NOT APPLICABLE: this browser draws overlay scrollbars, which take no layout space, so the page cannot shift. This test proves nothing here.',
    );

    await page.evaluate(() => document.fonts.ready);
    const main = page.getByRole('main');
    let formBottom = 0;
    // Content can still arrive after the first measure; refit until the form's height holds still.
    await expect(async () => {
      const bottom = await getBottom(main);
      await page.setViewportSize({
        width: VIEWPORT_WIDTH,
        height: bottom + SLACK_PX,
      });
      const settled = bottom === formBottom;
      formBottom = bottom;
      expect(settled).toBe(true);
    }).toPass({ intervals: [500], timeout: 15_000 });

    expect(await isPageScrollable(page)).toBe(false);
    const before = await measure(page, addField);

    await addField.click();
    const menu = page.getByRole('menu');
    await expect(menu).toBeVisible();
    const menuOpen = await measure(page, addField);

    await menu.getByRole('menuitem', { name: 'Text', exact: true }).click();
    await expect(menu).toBeHidden();
    await expect.poll(() => isPageScrollable(page)).toBe(true);
    const afterAdd = await measure(page, addField);

    const report = JSON.stringify({ before, menuOpen, afterAdd });
    console.log(`PROBE non-modal menu ${report}`);
    expect.soft(menuOpen, `menu open moved the page: ${report}`).toEqual(before);
    expect.soft(afterAdd, `field added moved the page: ${report}`).toEqual(before);
  });
});

async function getClassicScrollbarWidth(page: Page) {
  return page.evaluate(() => {
    const probe = document.createElement('div');
    probe.style.cssText =
      'position:absolute;top:-9999px;width:100px;height:100px;overflow:scroll';
    document.body.append(probe);
    const width = probe.offsetWidth - probe.clientWidth;
    probe.remove();
    return width;
  });
}

async function isPageScrollable(page: Page) {
  return page.evaluate(() =>
    [document.documentElement, document.body].some(
      (element) => element.scrollHeight > element.clientHeight,
    ),
  );
}

async function measure(page: Page, addField: Locator) {
  const addFieldBox = await addField.boundingBox();
  const bannerBox = await page.getByRole('banner').boundingBox();
  if (!addFieldBox || !bannerBox) {
    throw new Error('The Add a field button or the top bar is not on screen');
  }
  const bodyClientWidth = await page.evaluate(() => document.body.clientWidth);
  return {
    addFieldX: addFieldBox.x,
    bannerWidth: bannerBox.width,
    bodyClientWidth,
  };
}

async function getBottom(element: Locator) {
  return element.evaluate((node) =>
    Math.ceil(node.getBoundingClientRect().bottom),
  );
}
