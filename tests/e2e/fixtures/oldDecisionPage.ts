import { type Page, test } from '@playwright/test';

const OLD_DECISION_PAGE_COOKIE = 'e2e-old-decision-page';

/** Shows this page the old decision page and editor, which e2e builds alone allow, until the new ones launch. */
export async function requestOldDecisionPage(page: Page) {
  const { baseURL } = test.info().project.use;
  if (!baseURL) {
    throw new Error('requestOldDecisionPage needs a baseURL in the config');
  }
  await page
    .context()
    .addCookies([{ name: OLD_DECISION_PAGE_COOKIE, value: '1', url: baseURL }]);
}

/** Undoes requestOldDecisionPage, for a spec that visits both the old and the new decision page. */
export async function requestNewDecisionPage(page: Page) {
  await page.context().clearCookies({ name: OLD_DECISION_PAGE_COOKIE });
}
