import type {
  DecisionSchemaDefinition,
  ProposalTemplateSchema,
} from '@op/common';
import {
  type CreateOrganizationResult,
  createDecisionInstance,
  createDecisionProcess,
  createProposal,
} from '@op/common/testing/data';
import { ProposalStatus } from '@op/db/schema';
import type { Page } from '@playwright/test';

import { expect, test } from '../fixtures/index.js';

const closedRules = {
  proposals: { submit: false },
  voting: { submit: false },
  advancement: { method: 'manual' as const },
};

// No `proposalTemplate`: the phase's form row is the only source of fields.
const schema = {
  id: 'proposals-list-form-fields-e2e',
  version: '1.0.0',
  name: 'Proposals List Form Fields E2E',
  description: 'A submission phase with its own form, then two without one.',
  phases: [
    {
      id: 'submission',
      name: 'Submission',
      description: 'Members submit proposals.',
      rules: { ...closedRules, proposals: { submit: true } },
    },
    {
      id: 'shortlist',
      name: 'Shortlist',
      description: 'The admins read the proposals.',
      rules: closedRules,
    },
    {
      id: 'results',
      name: 'Results',
      description: 'The winning proposals.',
      rules: closedRules,
    },
  ],
} satisfies DecisionSchemaDefinition;

const proposalForm: ProposalTemplateSchema = {
  type: 'object',
  required: ['title'],
  'x-field-order': ['title', 'budget', 'location'],
  properties: {
    title: { type: 'string', title: 'Title', 'x-format': 'short-text' },
    budget: {
      type: 'object',
      title: 'Budget',
      'x-format': 'money',
      properties: {
        amount: { type: 'number' },
        currency: { type: 'string', default: 'USD' },
      },
    },
    location: {
      type: 'object',
      title: 'Location',
      'x-format': 'location',
      properties: { lat: { type: 'number' }, lng: { type: 'number' } },
    },
  },
};

const proposals = [
  {
    title: 'Riverside Benches',
    budget: { amount: 8000, currency: 'USD' },
    budgetText: '$8,000',
    location: { lat: 40.7128, lng: -74.006 },
  },
  {
    title: 'Library Garden',
    budget: { amount: 12500, currency: 'USD' },
    budgetText: '$12,500',
    location: { lat: 40.7306, lng: -73.9352 },
  },
];

test.use({ viewport: { width: 1440, height: 900 } });

test.describe('Proposals list under a phase proposal form', () => {
  // Covers the worst case of the waits in `expectMapAndBudgets` plus seeding.
  test.describe.configure({ timeout: 96_000 });

  test('the submission phase list shows the map and each budget from its own form', async ({
    authenticatedPage: page,
    org,
  }) => {
    const { slug } = await seedProcess({ org, currentStateId: 'submission' });

    await page.goto(`/en/decisions/${slug}/current`);

    await expectMapAndBudgets(page);
  });

  test('a later phase without a form lists proposals with the map and budgets of the nearest earlier form', async ({
    authenticatedPage: page,
    org,
  }) => {
    const { slug } = await seedProcess({ org, currentStateId: 'shortlist' });

    await page.goto(`/en/decisions/${slug}/current`);

    await expectMapAndBudgets(page);
  });
});

async function seedProcess({
  org,
  currentStateId,
}: {
  org: CreateOrganizationResult;
  currentStateId: string;
}) {
  const process = await createDecisionProcess({
    createdByProfileId: org.organizationProfile.id,
    schema,
  });
  const instance = await createDecisionInstance({
    processId: process.id,
    ownerProfileId: org.organizationProfile.id,
    authUserId: org.adminUser.authUserId,
    email: org.adminUser.email,
    schema,
    currentStateId,
    proposalForm: { phaseId: 'submission', schema: proposalForm },
  });
  const { proposalFormSchemaId } = instance;
  if (!proposalFormSchemaId) {
    throw new Error('The instance has no proposal form');
  }

  // With no transition rows, a current later phase still lists every
  // submitted proposal, as if all were advanced into it.
  for (const { title, budget, location } of proposals) {
    await createProposal({
      processInstanceId: instance.instance.id,
      submittedByProfileId: org.adminUser.profileId,
      authUserId: org.adminUser.authUserId,
      email: org.adminUser.email,
      status: ProposalStatus.SUBMITTED,
      formSchemaId: proposalFormSchemaId,
      proposalData: { title, budget, location },
    });
  }

  return instance;
}

async function expectMapAndBudgets(page: Page) {
  // The map leads when the effective form collects a location.
  await expect(
    page.getByRole('button', { name: 'Map view', pressed: true }),
  ).toBeVisible({ timeout: 36_000 });
  await expect(page.getByRole('button', { name: 'Grid view' })).toBeVisible();

  for (const { title, budgetText } of proposals) {
    await expect(page.getByRole('link', { name: title })).toBeVisible();
    await expect(page.getByText(budgetText)).toBeVisible();
  }

  // MapLibre's own canvas and zoom control: both render without tiles.
  await expect(page.getByRole('region', { name: 'Map' })).toBeVisible({
    timeout: 18_000,
  });
  await expect(page.getByRole('button', { name: 'Zoom in' })).toBeVisible();
}
