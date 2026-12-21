import { simpleVoting } from '@op/db/seedData/decisionTemplates';

import type {
  FormJsonSchema,
  XFormatPropertySchema,
} from '../../src/services/decision/types';

export const FOCUS_AREAS = [
  'Affordable Housing',
  'Climate Resilience',
  'Food Access',
  'Youth Programs',
  'Public Health',
  'Arts and Culture',
  'Workforce Development',
  'Digital Inclusion',
  'Public Safety',
  'Parks and Open Space',
  'Transit and Mobility',
  'Senior Services',
] as const;

export const PROJECT_STAGES = [
  { const: 'idea', title: 'Idea' },
  { const: 'planning', title: 'Planning' },
  { const: 'pilot', title: 'Pilot running' },
  { const: 'expansion', title: 'Expanding an existing program' },
] as const;

export const LANGUAGES = [
  { const: 'en', title: 'English' },
  { const: 'es', title: 'Spanish' },
  { const: 'ar', title: 'Arabic' },
  { const: 'zh', title: 'Chinese' },
  { const: 'vi', title: 'Vietnamese' },
  { const: 'multi', title: 'Several languages' },
] as const;

export const FISCAL_SPONSORSHIP = [
  { const: 'yes', title: 'Yes' },
  { const: 'no', title: 'No' },
  { const: 'unsure', title: 'Not sure yet' },
] as const;

/** Rich text fields with the share of a proposal's words each one gets. */
export const LONG_TEXT_FIELDS = [
  { key: 'summary', title: 'Summary', weight: 1 },
  { key: 'problemStatement', title: 'Problem statement', weight: 2 },
  { key: 'proposedSolution', title: 'Proposed solution', weight: 3 },
  { key: 'communityImpact', title: 'Community impact', weight: 2 },
  { key: 'implementationPlan', title: 'Implementation plan', weight: 3 },
  { key: 'timelineMilestones', title: 'Timeline and milestones', weight: 1 },
  { key: 'risksAndMitigation', title: 'Risks and mitigation', weight: 1 },
  { key: 'sustainabilityPlan', title: 'Sustainability plan', weight: 1 },
  { key: 'teamAndPartners', title: 'Team and partners', weight: 1 },
] as const;

export const SHORT_TEXT_FIELDS = [
  { key: 'leadOrganization', title: 'Lead organization' },
  { key: 'projectLead', title: 'Project lead' },
  { key: 'contactRole', title: 'Role of the contact person' },
  { key: 'estimatedBeneficiaries', title: 'People who benefit' },
  { key: 'website', title: 'Website' },
] as const;

const longTextProperties: Record<string, XFormatPropertySchema> =
  Object.fromEntries(
    LONG_TEXT_FIELDS.map(({ key, title }) => [
      key,
      { type: 'string', title, 'x-format': 'long-text' },
    ]),
  );

const shortTextProperties: Record<string, XFormatPropertySchema> =
  Object.fromEntries(
    SHORT_TEXT_FIELDS.map(({ key, title }) => [
      key,
      { type: 'string', title, 'x-format': 'short-text', maxLength: 120 },
    ]),
  );

/**
 * The 22-field proposal form. There is no date `x-format`: `startDate` is a
 * short text with the JSON Schema `date` format, and the editor shows it as
 * plain text.
 */
export const scaleProposalTemplate: FormJsonSchema = {
  type: 'object',
  required: [
    'title',
    'category',
    'budget',
    'location',
    'summary',
    'problemStatement',
    'proposedSolution',
  ],
  'x-field-order': [
    'title',
    'category',
    'budget',
    'location',
    'summary',
    'problemStatement',
    'proposedSolution',
    'communityImpact',
    'implementationPlan',
    'timelineMilestones',
    'risksAndMitigation',
    'sustainabilityPlan',
    'teamAndPartners',
    'leadOrganization',
    'projectLead',
    'contactRole',
    'startDate',
    'estimatedBeneficiaries',
    'website',
    'projectStage',
    'primaryLanguage',
    'fiscalSponsorship',
  ],
  properties: {
    title: {
      type: 'string',
      title: 'Proposal title',
      'x-format': 'short-text',
      maxLength: 50,
    },
    category: {
      type: 'array',
      title: 'Focus areas',
      'x-format': 'dropdown',
      minItems: 1,
      items: {
        type: 'string',
        oneOf: FOCUS_AREAS.map((label) => ({ const: label, title: label })),
      },
    },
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
      title: 'Project location',
      'x-format': 'location',
      'x-map-default': { center: { lat: 37.8044, lng: -122.2712 }, zoom: 11 },
    },
    ...longTextProperties,
    ...shortTextProperties,
    startDate: {
      type: 'string',
      title: 'Planned start date',
      'x-format': 'short-text',
      format: 'date',
    },
    projectStage: {
      type: 'string',
      title: 'Project stage',
      'x-format': 'dropdown',
      oneOf: [...PROJECT_STAGES],
    },
    primaryLanguage: {
      type: 'string',
      title: 'Main language of the project',
      'x-format': 'dropdown',
      oneOf: [...LANGUAGES],
    },
    fiscalSponsorship: {
      type: 'string',
      title: 'Do you have a fiscal sponsor?',
      'x-format': 'dropdown',
      oneOf: [...FISCAL_SPONSORSHIP],
    },
  },
};

/** The seeded Simple Voting template with the scale form in place of its own. */
export const scaleProcessSchema = {
  ...simpleVoting,
  id: 'scale-seed',
  name: 'Scale Seed Process',
  description:
    'Simple Voting with a 22-field proposal form, for load measurements.',
  proposalTemplate: scaleProposalTemplate,
};
