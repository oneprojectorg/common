import { type Page, test } from '@playwright/test';

/** Shows this page the old decision page, which e2e builds alone allow, until the new one launches. */
export async function requestOldDecisionPage(page: Page) {
  const { baseURL } = test.info().project.use;
  if (!baseURL) {
    throw new Error('requestOldDecisionPage needs a baseURL in the config');
  }
  await page
    .context()
    .addCookies([{ name: 'e2e-old-decision-page', value: '1', url: baseURL }]);
}
