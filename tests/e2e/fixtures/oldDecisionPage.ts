import type { Page } from '@playwright/test';

/** Shows this page the old decision page, which e2e builds alone allow, until the new one launches. */
export async function requestOldDecisionPage(page: Page) {
  await page.context().addCookies([
    {
      name: 'e2e-old-decision-page',
      value: '1',
      url: 'http://localhost:4100',
    },
  ]);
}
