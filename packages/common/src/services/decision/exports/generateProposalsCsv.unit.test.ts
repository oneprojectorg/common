import { parse } from 'csv-parse/sync';
import { describe, expect, it } from 'vitest';

import type { ProposalTemplateSchema, RubricTemplateSchema } from '../types';
import {
  type ProposalForExport,
  generateProposalsCsv,
} from './generateProposalsCsv';
import type { DevelopedProposalSource } from './listDevelopedProposalSourcesForExport';
import type {
  ReviewAnswersForExport,
  SubmittedReviewAnswers,
} from './listReviewAnswersForExport';

/**
 * The Simple Voting template, trimmed to the fields the CSV reads. The long
 * text field is `summary` — there is no `description` property on any current
 * template, which is the crux of the bug these tests pin down.
 */
const template: ProposalTemplateSchema = {
  type: 'object',
  properties: {
    title: {
      type: 'string',
      title: 'Proposal title',
      'x-format': 'short-text',
    },
    summary: {
      type: 'string',
      title: 'Proposal summary',
      'x-format': 'long-text',
    },
    budget: { type: 'object', title: 'Budget', 'x-format': 'money' },
  },
  'x-field-order': ['title', 'budget', 'summary'],
  required: ['title', 'summary'],
};

/** A TipTap fragment carrying one paragraph of text. */
const paragraph = (text: string) => ({
  type: 'doc',
  content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
});

// The list item's author carries an email; the export must not write it.
const submittedBy = { name: 'Ada Lovelace', email: 'ada@example.com' };

const baseProposal: ProposalForExport = {
  id: 'proposal-1',
  processInstanceId: 'instance-1',
  formSchemaId: null,
  profileId: 'profile-1',
  status: 'submitted',
  shortCode: null,
  proposalData: { category: [], attachmentIds: [] },
  profile: { name: 'Bike lanes on Main St' },
  submittedBy,
  likesCount: 0,
  commentsCount: 0,
  followersCount: 0,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  proposalTemplate: template,
  documentContent: undefined,
};

const makeProposal = (
  overrides: Partial<ProposalForExport> = {},
): ProposalForExport => ({ ...baseProposal, ...overrides });

const noReviewAnswers: ReviewAnswersForExport = {
  phases: [],
  reviewsByProposalId: new Map(),
};

const noSources = new Map<string, DevelopedProposalSource[]>();

const getProposalUrl = (proposalProfileId: string) =>
  `https://app.example.test/decisions/sample-process/proposal/${proposalProfileId}`;

const getProposalReviewsUrl = (proposalProfileId: string) =>
  `${getProposalUrl(proposalProfileId)}/reviews`;

const linksWithoutReviews = {
  reviewedProposalIds: new Set<string>(),
  getProposalUrl,
  getProposalReviewsUrl,
};

/**
 * Builds the export rows from per-proposal lookups. A proposal's reviews here
 * already hold its sources' reviews, so each source gets none of its own.
 */
const generateCsvFromLookups = ({
  proposals,
  reviewAnswers,
  sourcesByProposalId,
  reviewedProposalIds,
  getProposalUrl,
  getProposalReviewsUrl,
}: {
  proposals: ProposalForExport[];
  reviewAnswers: ReviewAnswersForExport;
  sourcesByProposalId: ReadonlyMap<string, DevelopedProposalSource[]>;
  reviewedProposalIds: ReadonlySet<string>;
  getProposalUrl: (proposalProfileId: string) => string;
  getProposalReviewsUrl: (proposalProfileId: string) => string;
}) =>
  generateProposalsCsv({
    rows: proposals.map((proposal) => ({
      proposal,
      reviews: reviewAnswers.reviewsByProposalId.get(proposal.id) ?? [],
      hasSubmittedReview: reviewedProposalIds.has(proposal.id),
      sources: (sourcesByProposalId.get(proposal.id) ?? []).map((source) => ({
        ...source,
        reviews: [],
        hasSubmittedReview: reviewedProposalIds.has(source.id),
      })),
    })),
    reviewPhases: reviewAnswers.phases,
    getProposalUrl,
    getProposalReviewsUrl,
  });

const generateCsv = (proposals: ProposalForExport[]) =>
  generateCsvFromLookups({
    proposals,
    reviewAnswers: noReviewAnswers,
    sourcesByProposalId: noSources,
    ...linksWithoutReviews,
  });

/**
 * Reads the fully-quoted CSV `csv-stringify` emits under `{ quoted: true }`.
 *
 * Uses `csv-parse` — the sibling of the `csv-stringify` the exporter writes
 * with — rather than splitting on delimiters, which mis-aligns columns the
 * moment a value contains a comma or newline. Proposal text routinely does.
 *
 * Left strict on purpose: a row whose width disagrees with the header is a bug
 * in the generator, and it should fail here rather than quietly shift every
 * column after it and be asserted against as though it were correct.
 */
const parseCsv = (csv: string): string[][] => parse(csv);

/** Parse the single data row out of a generated CSV into a header→value map. */
const parseSingleRow = (csv: string): Record<string, string> => {
  const [headers = [], values = []] = parseCsv(csv.trim());
  return Object.fromEntries(headers.map((h, i) => [h, values[i] ?? '']));
};

describe('generateProposalsCsv description column', () => {
  it('exports the summary a templated proposal was submitted with', async () => {
    const csv = await generateCsv([
      makeProposal({
        documentContent: {
          type: 'json',
          fragments: {
            title: paragraph('Bike lanes on Main St'),
            summary: paragraph('Protected lanes from 1st to 9th.'),
          },
        },
      }),
    ]);

    expect(parseSingleRow(csv).Description).toBe(
      'Protected lanes from 1st to 9th.',
    );
  });

  it('still reads the legacy single `default` fragment', async () => {
    const csv = await generateCsv([
      makeProposal({
        proposalTemplate: null,
        documentContent: {
          type: 'json',
          fragments: { default: paragraph('A legacy untemplated proposal.') },
        },
      }),
    ]);

    expect(parseSingleRow(csv).Description).toBe(
      'A legacy untemplated proposal.',
    );
  });

  it('exports an empty description when the document has no text', async () => {
    const csv = await generateCsv([
      makeProposal({
        documentContent: { type: 'json', fragments: {} },
      }),
    ]);

    expect(parseSingleRow(csv).Description).toBe('');
  });
});

describe('generateProposalsCsv submitter columns', () => {
  it('does not include the submitter email, which is PII', async () => {
    const csv = await generateCsv([makeProposal()]);

    const [headers = []] = parseCsv(csv.trim());
    expect(headers).not.toContain('Submitter Email');
  });
});

describe('generateProposalsCsv budget/category/location columns', () => {
  const templateWithResolvableFields: ProposalTemplateSchema = {
    ...template,
    properties: {
      ...template.properties,
      category: {
        type: 'string',
        title: 'Category',
        'x-format': 'dropdown',
        oneOf: [
          { const: 'Housing', title: 'Housing' },
          { const: 'Transit', title: 'Transit' },
        ],
      },
      location: { type: 'object', title: 'Location', 'x-format': 'location' },
    },
  };

  // Legacy numeric budget schema: it can only ever resolve a bare amount
  // (no currency), and a fragment that fails to parse into a real amount
  // resolves to `0` via `extractBudgetValue` — the same value a
  // genuinely-zero budget would produce.
  const templateWithLegacyBudget: ProposalTemplateSchema = {
    ...template,
    properties: {
      ...template.properties,
      budget: { type: 'number', title: 'Budget', 'x-format': 'money' },
    },
  };

  it('resolves budget/category/location from the live document over a stale snapshot', async () => {
    const csv = await generateCsv([
      makeProposal({
        proposalTemplate: templateWithResolvableFields,
        proposalData: {
          category: ['Housing'],
          budget: { amount: 100, currency: 'USD' },
          location: { lat: 1, lng: 1, address: 'Old address' },
          attachmentIds: [],
        },
        documentContent: {
          type: 'json',
          fragments: {
            summary: paragraph('Protected lanes from 1st to 9th.'),
            budget: paragraph('{"amount":5000,"currency":"USD"}'),
            category: paragraph('Transit'),
            location: paragraph(
              '{"lat":41.5,"lng":-81.6,"address":"456 Elm St"}',
            ),
          },
        },
      }),
    ]);

    const row = parseSingleRow(csv);
    expect(row.Budget).toBe('5000');
    expect(row.Categories).toBe('Transit');
    expect(row.Address).toBe('456 Elm St');
    expect(row.Latitude).toBe('41.5');
    expect(row.Longitude).toBe('-81.6');
  });

  it('keeps the snapshot values when the template has no matching fields', async () => {
    const csv = await generateCsv([
      makeProposal({
        proposalData: {
          category: ['Housing'],
          budget: { amount: 100, currency: 'USD' },
          attachmentIds: [],
        },
        documentContent: {
          type: 'json',
          fragments: {
            summary: paragraph('Protected lanes from 1st to 9th.'),
          },
        },
      }),
    ]);

    const row = parseSingleRow(csv);
    expect(row.Budget).toBe('100');
    expect(row.Categories).toBe('Housing');
  });

  it('keeps the snapshot budget when the document fragment is unparseable', async () => {
    const csv = await generateCsv([
      makeProposal({
        proposalTemplate: templateWithResolvableFields,
        proposalData: {
          category: [],
          budget: { amount: 100, currency: 'USD' },
          attachmentIds: [],
        },
        documentContent: {
          type: 'json',
          fragments: {
            summary: paragraph('Protected lanes from 1st to 9th.'),
            budget: paragraph('not json'),
          },
        },
      }),
    ]);

    expect(parseSingleRow(csv).Budget).toBe('100');
  });

  it('keeps the snapshot categories when the document fragment resolves to a non-list value', async () => {
    const templateWithUntypedCategory: ProposalTemplateSchema = {
      ...template,
      properties: {
        ...template.properties,
        // No `x-format` — the fragment falls through `assembleProposalData`'s
        // generic JSON-parse branch, which can resolve to a number rather
        // than a string or array.
        category: { type: 'string', title: 'Category' },
      },
    };

    const csv = await generateCsv([
      makeProposal({
        proposalTemplate: templateWithUntypedCategory,
        proposalData: {
          category: ['Housing'],
          attachmentIds: [],
        },
        documentContent: {
          type: 'json',
          fragments: {
            summary: paragraph('Protected lanes from 1st to 9th.'),
            category: paragraph('42'),
          },
        },
      }),
    ]);

    expect(parseSingleRow(csv).Categories).toBe('Housing');
  });

  it('reflects the document when every category is deliberately cleared', async () => {
    const templateWithMultiCategory: ProposalTemplateSchema = {
      ...template,
      properties: {
        ...template.properties,
        category: {
          type: 'array',
          title: 'Category',
          'x-format': 'dropdown',
          items: { type: 'string' },
        },
      },
    };

    const csv = await generateCsv([
      makeProposal({
        proposalTemplate: templateWithMultiCategory,
        proposalData: { category: ['Housing'], attachmentIds: [] },
        documentContent: {
          type: 'json',
          fragments: {
            summary: paragraph('Protected lanes from 1st to 9th.'),
            // A cleared multi-select resolves to a real (non-malformed)
            // empty array, not an absent fragment.
            category: paragraph('[]'),
          },
        },
      }),
    ]);

    expect(parseSingleRow(csv).Categories).toBe('');
  });

  it('keeps the snapshot budget when a legacy numeric field resolves to the ambiguous zero sentinel', async () => {
    const csv = await generateCsv([
      makeProposal({
        proposalTemplate: templateWithLegacyBudget,
        proposalData: {
          category: [],
          budget: { amount: 5000, currency: 'USD' },
          attachmentIds: [],
        },
        documentContent: {
          type: 'json',
          fragments: {
            summary: paragraph('Protected lanes from 1st to 9th.'),
            budget: paragraph('null'),
          },
        },
      }),
    ]);

    expect(parseSingleRow(csv).Budget).toBe('5000');
  });

  it('keeps the snapshot currency when a legacy numeric field resolves a new amount', async () => {
    const csv = await generateCsv([
      makeProposal({
        proposalTemplate: templateWithLegacyBudget,
        proposalData: {
          category: [],
          budget: { amount: 100, currency: 'EUR' },
          attachmentIds: [],
        },
        documentContent: {
          type: 'json',
          fragments: {
            summary: paragraph('Protected lanes from 1st to 9th.'),
            budget: paragraph('500'),
          },
        },
      }),
    ]);

    const row = parseSingleRow(csv);
    expect(row.Budget).toBe('500');
    expect(row.Currency).toBe('EUR');
  });

  it('adopts a moved pin while keeping the old address until it re-geocodes', async () => {
    const csv = await generateCsv([
      makeProposal({
        proposalTemplate: templateWithResolvableFields,
        proposalData: {
          category: [],
          // A previously-geocoded place — `placeLat`/`placeLng` pin the old
          // point and `getPlaceCoordinates` prefers them over `lat`/`lng`,
          // so they must not survive into the moved-pin result below.
          location: {
            lat: 1,
            lng: 1,
            address: '456 Elm St',
            placeLat: 1,
            placeLng: 1,
          },
          attachmentIds: [],
        },
        documentContent: {
          type: 'json',
          fragments: {
            summary: paragraph('Protected lanes from 1st to 9th.'),
            // No address — a pin dropped before the async reverse-geocode
            // resolved, or one that never matched.
            location: paragraph('{"lat":41.5,"lng":-81.6}'),
          },
        },
      }),
    ]);

    const row = parseSingleRow(csv);
    expect(row.Address).toBe('456 Elm St');
    expect(row.Latitude).toBe('41.5');
    expect(row.Longitude).toBe('-81.6');
  });

  it('keeps the old address when the document resolves a place id but no address', async () => {
    const csv = await generateCsv([
      makeProposal({
        proposalTemplate: templateWithResolvableFields,
        proposalData: {
          category: [],
          location: { lat: 1, lng: 1, address: '456 Elm St' },
          attachmentIds: [],
        },
        documentContent: {
          type: 'json',
          fragments: {
            summary: paragraph('Protected lanes from 1st to 9th.'),
            location: paragraph(
              '{"lat":41.5,"lng":-81.6,"placeId":"place-123"}',
            ),
          },
        },
      }),
    ]);

    expect(parseSingleRow(csv).Address).toBe('456 Elm St');
  });
});

describe('generateProposalsCsv custom template fields', () => {
  /**
   * A process author added a "Priority Level" dropdown and a "Volunteer
   * Stipend" money field on top of the default title/summary/budget
   * fields — the "process that has multiple parts to their template"
   * shape reported as broken: any template field beyond the fixed
   * title/description/budget/category/location set had no column at all,
   * so its value never made it into the export.
   */
  const templateWithCustomFields: ProposalTemplateSchema = {
    ...template,
    properties: {
      ...template.properties,
      priority: {
        type: 'string',
        title: 'Priority Level',
        'x-format': 'dropdown',
        oneOf: [
          { const: 'high', title: 'High' },
          { const: 'low', title: 'Low' },
        ],
      },
      stipend: {
        type: 'object',
        title: 'Volunteer Stipend',
        'x-format': 'money',
      },
    },
    'x-field-order': ['title', 'budget', 'summary', 'priority', 'stipend'],
  };

  /**
   * The real-world shape behind the bug report: the template builder's "Add
   * field" always starts a new field as `short-text`, so the ordinary way an
   * author adds "multiple parts to their template" is a second (or third)
   * long-text/short-text question — "Problem statement", "Proposed
   * solution", "Budget justification" — not a dropdown or money field.
   * `collectProposalBodyDoc` mashes every text-format field into one
   * unlabeled `Description` blob with no separator, so from the author's
   * side this is indistinguishable from every field but one going missing.
   */
  const templateWithTwoTextFields: ProposalTemplateSchema = {
    ...template,
    properties: {
      ...template.properties,
      details: {
        type: 'string',
        title: 'Details',
        'x-format': 'long-text',
      },
    },
    'x-field-order': ['title', 'budget', 'summary', 'details'],
  };

  it('gives a second long-text field its own column instead of only merging it into Description', async () => {
    const csv = await generateCsv([
      makeProposal({
        proposalTemplate: templateWithTwoTextFields,
        proposalData: { category: [], attachmentIds: [] },
        documentContent: {
          type: 'json',
          fragments: {
            summary: paragraph('Protected lanes from 1st to 9th.'),
            details: paragraph('Full budget breakdown attached.'),
          },
        },
      }),
    ]);

    const row = parseSingleRow(csv);
    expect(row['Details']).toBe('Full budget breakdown attached.');
    // Description keeps its existing merged-blob behavior for
    // backward compatibility — this isn't a replacement for it.
    expect(row.Description).toContain('Protected lanes from 1st to 9th.');
    expect(row.Description).toContain('Full budget breakdown attached.');
  });

  it('exports a custom dropdown field resolved from the live document', async () => {
    const csv = await generateCsv([
      makeProposal({
        proposalTemplate: templateWithCustomFields,
        proposalData: { category: [], attachmentIds: [] },
        documentContent: {
          type: 'json',
          fragments: {
            summary: paragraph('Protected lanes from 1st to 9th.'),
            priority: paragraph('high'),
          },
        },
      }),
    ]);

    expect(parseSingleRow(csv)['Priority Level']).toBe('High');
  });

  it('falls back to the snapshot for a custom field with no document fragment', async () => {
    // Custom template fields aren't known `ProposalData` keys, so this can't
    // be a plain object literal without failing the excess-property check;
    // `Object.assign` builds the same shape without tripping it.
    const proposalDataWithStipend = Object.assign(
      { category: [], attachmentIds: [] },
      { stipend: { amount: 250, currency: 'USD' } },
    );

    const csv = await generateCsv([
      makeProposal({
        proposalTemplate: templateWithCustomFields,
        proposalData: proposalDataWithStipend,
        documentContent: {
          type: 'json',
          fragments: {
            summary: paragraph('Protected lanes from 1st to 9th.'),
          },
        },
      }),
    ]);

    expect(parseSingleRow(csv)['Volunteer Stipend']).toBe('250 USD');
  });

  it('disambiguates a custom field header that collides with a fixed column', async () => {
    const templateWithStatusField: ProposalTemplateSchema = {
      ...template,
      properties: {
        ...template.properties,
        status: {
          type: 'string',
          title: 'Status',
          'x-format': 'dropdown',
          oneOf: [{ const: 'green', title: 'Green' }],
        },
      },
      'x-field-order': ['title', 'budget', 'summary', 'status'],
    };

    const csv = await generateCsv([
      makeProposal({
        proposalTemplate: templateWithStatusField,
        proposalData: { category: [], attachmentIds: [] },
        documentContent: {
          type: 'json',
          fragments: {
            summary: paragraph('Protected lanes from 1st to 9th.'),
            status: paragraph('green'),
          },
        },
      }),
    ]);

    const [headers = [], values = []] = parseCsv(csv.trim());
    // The real proposal status ("submitted") keeps the plain "Status"
    // header; the custom field that happens to share that title must not
    // silently overwrite it in a header-keyed reader.
    expect(values[headers.indexOf('Status')]).toBe('submitted');
    expect(values[headers.indexOf('Status (status)')]).toBe('Green');
  });

  it('disambiguates two custom fields that share the same display title', async () => {
    const templateWithDuplicateTitles: ProposalTemplateSchema = {
      ...template,
      properties: {
        ...template.properties,
        notesA: {
          type: 'string',
          title: 'Notes',
          'x-format': 'dropdown',
          oneOf: [{ const: 'a', title: 'Option A' }],
        },
        notesB: {
          type: 'string',
          title: 'Notes',
          'x-format': 'dropdown',
          oneOf: [{ const: 'b', title: 'Option B' }],
        },
      },
      'x-field-order': ['title', 'budget', 'summary', 'notesA', 'notesB'],
    };

    const csv = await generateCsv([
      makeProposal({
        proposalTemplate: templateWithDuplicateTitles,
        proposalData: { category: [], attachmentIds: [] },
        documentContent: {
          type: 'json',
          fragments: {
            summary: paragraph('Protected lanes from 1st to 9th.'),
            notesA: paragraph('a'),
            notesB: paragraph('b'),
          },
        },
      }),
    ]);

    const [headers = [], values = []] = parseCsv(csv.trim());
    expect(values[headers.indexOf('Notes')]).toBe('Option A');
    expect(values[headers.indexOf('Notes (notesB)')]).toBe('Option B');
  });

  it('disambiguates a header even when the single-shot fallback string is itself already taken', async () => {
    // Field "c" is (deliberately, for this test) titled with the exact
    // string field "b"'s fallback would produce, and is ordered before "a"
    // and "b" — so by the time "b" collides with "a"'s plain "Notes" and
    // computes its one-shot fallback "Notes (b)", that string is already
    // reserved by "c". A single disambiguation pass can't see that; it has
    // to keep retrying until the result is actually free.
    const templateWithChainedCollision: ProposalTemplateSchema = {
      ...template,
      properties: {
        ...template.properties,
        c: { type: 'string', title: 'Notes (b)', 'x-format': 'short-text' },
        a: { type: 'string', title: 'Notes', 'x-format': 'short-text' },
        b: { type: 'string', title: 'Notes', 'x-format': 'short-text' },
      },
      'x-field-order': ['title', 'budget', 'summary', 'c', 'a', 'b'],
    };

    const csv = await generateCsv([
      makeProposal({
        proposalTemplate: templateWithChainedCollision,
        proposalData: { category: [], attachmentIds: [] },
        documentContent: {
          type: 'json',
          fragments: {
            summary: paragraph('Protected lanes from 1st to 9th.'),
            c: paragraph('field c value'),
            a: paragraph('field a value'),
            b: paragraph('field b value'),
          },
        },
      }),
    ]);

    const [headers = [], values = []] = parseCsv(csv.trim());
    // Every header must be unique — no header-keyed reader silently loses
    // a value to a same-named column.
    expect(new Set(headers).size).toBe(headers.length);
    expect(values[headers.indexOf('Notes (b)')]).toBe('field c value');
    expect(values[headers.indexOf('Notes')]).toBe('field a value');
    expect(values[headers.indexOf('Notes (b) (b)')]).toBe('field b value');
  });

  it('resolves a numeric-looking option const to its display title', async () => {
    const templateWithRadioField: ProposalTemplateSchema = {
      ...template,
      properties: {
        ...template.properties,
        likelihood: {
          type: 'string',
          title: 'Likelihood to recommend',
          'x-format': 'radio',
          oneOf: [{ const: '5', title: 'Extremely likely' }],
        },
      },
      'x-field-order': ['title', 'budget', 'summary', 'likelihood'],
    };

    const csv = await generateCsv([
      makeProposal({
        proposalTemplate: templateWithRadioField,
        proposalData: { category: [], attachmentIds: [] },
        documentContent: {
          type: 'json',
          fragments: {
            summary: paragraph('Protected lanes from 1st to 9th.'),
            likelihood: paragraph('5'),
          },
        },
      }),
    ]);

    expect(parseSingleRow(csv)['Likelihood to recommend']).toBe(
      'Extremely likely',
    );
  });
});

describe('generateProposalsCsv code column', () => {
  it('exports the proposal code next to the id, as printed in the ballot guide', async () => {
    const row = parseSingleRow(
      await generateCsv([makeProposal({ shortCode: 214 })]),
    );

    expect(row['Code']).toBe('214');
  });

  it('exports an empty code for a draft, which has none', async () => {
    const row = parseSingleRow(
      await generateCsv([makeProposal({ status: 'draft', shortCode: null })]),
    );

    expect(row['Code']).toBe('');
  });
});

describe('generateProposalsCsv link columns', () => {
  it('appends the link columns after the proposal columns', async () => {
    const [headers = []] = parseCsv(await generateCsv([makeProposal()]));

    expect(headers.slice(-3)).toEqual([
      'Proposal Link',
      'Contributing Proposal Links',
      'Review Links',
    ]);
  });

  it('links the row to its proposal by profile id', async () => {
    const csv = await generateCsv([makeProposal({ profileId: 'profile-7' })]);

    expect(parseSingleRow(csv)['Proposal Link']).toBe(
      'https://app.example.test/decisions/sample-process/proposal/profile-7',
    );
  });

  it('joins the links of the contributing proposals in the given order', async () => {
    const csv = await generateCsvFromLookups({
      proposals: [makeProposal({ shortCode: 301 })],
      reviewAnswers: noReviewAnswers,
      ...linksWithoutReviews,
      sourcesByProposalId: new Map([
        [
          'proposal-1',
          [
            { id: 'source-b', profileId: 'profile-b' },
            { id: 'source-a', profileId: 'profile-a' },
            { id: 'source-c', profileId: 'profile-c' },
          ],
        ],
      ]),
    });

    expect(parseSingleRow(csv)['Contributing Proposal Links']).toBe(
      [
        'https://app.example.test/decisions/sample-process/proposal/profile-b',
        'https://app.example.test/decisions/sample-process/proposal/profile-a',
        'https://app.example.test/decisions/sample-process/proposal/profile-c',
      ].join(', '),
    );
  });

  it('exports an empty contributing proposal links cell for a proposal without sources', async () => {
    const csv = await generateCsvFromLookups({
      proposals: [makeProposal(), makeProposal({ id: 'proposal-2' })],
      reviewAnswers: noReviewAnswers,
      ...linksWithoutReviews,
      sourcesByProposalId: new Map([
        ['proposal-1', [{ id: 'source-a', profileId: 'profile-a' }]],
      ]),
    });

    const [headers = [], firstRow = [], secondRow = []] = parseCsv(csv);
    const links = headers.indexOf('Contributing Proposal Links');
    expect(firstRow[links]).toBe(
      'https://app.example.test/decisions/sample-process/proposal/profile-a',
    );
    expect(secondRow[links]).toBe('');
  });
});

describe('generateProposalsCsv review links column', () => {
  const twoSources = new Map([
    [
      'proposal-1',
      [
        { id: 'source-a', profileId: 'profile-a' },
        { id: 'source-b', profileId: 'profile-b' },
      ],
    ],
  ]);

  it('links the reviews page of a proposal with a submitted review', async () => {
    const csv = await generateCsvFromLookups({
      proposals: [makeProposal({ profileId: 'profile-7' })],
      reviewAnswers: noReviewAnswers,
      sourcesByProposalId: noSources,
      ...linksWithoutReviews,
      reviewedProposalIds: new Set(['proposal-1']),
    });

    expect(parseSingleRow(csv)['Review Links']).toBe(
      'https://app.example.test/decisions/sample-process/proposal/profile-7/reviews',
    );
  });

  it('links the reviews pages of a developed proposal and of each source with a submitted review, leaving out a source without one', async () => {
    const csv = await generateCsvFromLookups({
      proposals: [makeProposal({ profileId: 'profile-7' })],
      reviewAnswers: noReviewAnswers,
      sourcesByProposalId: twoSources,
      ...linksWithoutReviews,
      reviewedProposalIds: new Set(['proposal-1', 'source-b']),
    });

    expect(parseSingleRow(csv)['Review Links']).toBe(
      [
        'https://app.example.test/decisions/sample-process/proposal/profile-7/reviews',
        'https://app.example.test/decisions/sample-process/proposal/profile-b/reviews',
      ].join(', '),
    );
  });

  it('leaves the review links empty when neither the proposal nor its sources have a submitted review', async () => {
    const csv = await generateCsvFromLookups({
      proposals: [makeProposal()],
      reviewAnswers: noReviewAnswers,
      sourcesByProposalId: twoSources,
      ...linksWithoutReviews,
    });

    expect(parseSingleRow(csv)['Review Links']).toBe('');
  });
});

describe('generateProposalsCsv custom field named like a fixed column', () => {
  it('given a template field keyed Code, then the fixed Code column keeps the short code and the field gets its own disambiguated column', async () => {
    const templateWithCodeField: ProposalTemplateSchema = {
      ...template,
      properties: {
        ...template.properties,
        Code: { type: 'string', title: 'Code', 'x-format': 'short-text' },
      },
      'x-field-order': ['title', 'budget', 'summary', 'Code'],
    };

    const row = parseSingleRow(
      await generateCsv([
        makeProposal({
          shortCode: 214,
          proposalTemplate: templateWithCodeField,
          proposalData: { title: 'Lighting', Code: 'custom answer' },
        }),
      ]),
    );

    expect(row['Code']).toBe('214');
    expect(row['Code (Code)']).toBe('custom answer');
  });
});

describe('generateProposalsCsv review answer columns', () => {
  const rubric: RubricTemplateSchema = {
    type: 'object',
    properties: {
      topic: {
        type: 'array',
        title: 'Topic',
        'x-format': 'dropdown',
        items: {
          type: 'string',
          oneOf: [
            { const: 'topic-parks', title: 'Parks' },
            { const: 'topic-roads', title: 'Roads' },
            { const: 'topic-library', title: 'Library' },
          ],
        },
      },
      feasible: {
        type: 'string',
        title: 'Feasible',
        'x-format': 'dropdown',
        oneOf: [
          { const: 'yes', title: 'Yes' },
          { const: 'no', title: 'No' },
        ],
      },
      notes: { type: 'string', title: 'Notes', 'x-format': 'long-text' },
    },
    'x-field-order': ['feasible', 'topic', 'notes'],
  };

  const allFieldKeys = ['feasible', 'topic', 'notes'];

  const reviewPhase = {
    phaseId: 'review',
    name: 'Review',
    rubricTemplate: rubric,
    fieldKeys: allFieldKeys,
  };

  const withReviews = (
    reviews: SubmittedReviewAnswers[],
    phases = [reviewPhase],
  ): ReviewAnswersForExport => ({
    phases,
    reviewsByProposalId: new Map([['proposal-1', reviews]]),
  });

  it('adds one column per rubric field in rubric order before the review links column', async () => {
    const csv = await generateCsvFromLookups({
      sourcesByProposalId: noSources,
      ...linksWithoutReviews,
      proposals: [makeProposal()],
      reviewAnswers: withReviews([
        { phaseId: 'review', answers: { feasible: 'yes' } },
      ]),
    });

    const [headers = []] = parseCsv(csv);
    expect(headers.slice(-4)).toEqual([
      'Review: Feasible',
      'Review: Topic',
      'Review: Notes',
      'Review Links',
    ]);
    expect(headers.filter((header) => !header.startsWith('Review:'))).toEqual(
      parseCsv(await generateCsv([makeProposal()]))[0],
    );
  });

  it('adds columns only for the fields requested of each phase', async () => {
    const csv = await generateCsvFromLookups({
      proposals: [makeProposal()],
      reviewAnswers: withReviews(
        [{ phaseId: 'review', answers: { feasible: 'yes', notes: 'Fine.' } }],
        [{ ...reviewPhase, fieldKeys: ['topic'] }],
      ),
      sourcesByProposalId: noSources,
      ...linksWithoutReviews,
    });

    const [headers = []] = parseCsv(csv);
    expect(headers.filter((header) => header.startsWith('Review:'))).toEqual([
      'Review: Topic',
    ]);
  });

  it('writes a multi-select answer as its option titles', async () => {
    const csv = await generateCsvFromLookups({
      sourcesByProposalId: noSources,
      ...linksWithoutReviews,
      proposals: [makeProposal()],
      reviewAnswers: withReviews([
        {
          phaseId: 'review',
          answers: { topic: ['topic-parks', 'topic-roads'] },
        },
      ]),
    });

    expect(parseSingleRow(csv)['Review: Topic']).toBe('Parks, Roads');
  });

  it('joins the distinct answers of two reviewers into one cell', async () => {
    const csv = await generateCsvFromLookups({
      sourcesByProposalId: noSources,
      ...linksWithoutReviews,
      proposals: [makeProposal()],
      reviewAnswers: withReviews([
        {
          phaseId: 'review',
          answers: {
            feasible: 'yes',
            topic: ['topic-parks', 'topic-roads'],
            notes: 'Needs a site visit.',
          },
        },
        {
          phaseId: 'review',
          answers: {
            feasible: 'no',
            topic: ['topic-roads', 'topic-library'],
            notes: 'Cost is too high.',
          },
        },
      ]),
    });

    const row = parseSingleRow(csv);
    expect(row['Review: Feasible']).toBe('Yes, No');
    expect(row['Review: Topic']).toBe('Parks, Roads, Library');
    expect(row['Review: Notes']).toBe('Needs a site visit.\nCost is too high.');
  });

  it('keeps the answers of two phases in their own columns', async () => {
    const shortlistPhase = {
      phaseId: 'shortlist',
      name: 'Shortlist',
      rubricTemplate: rubric,
      fieldKeys: allFieldKeys,
    };

    const csv = await generateCsvFromLookups({
      sourcesByProposalId: noSources,
      ...linksWithoutReviews,
      proposals: [makeProposal()],
      reviewAnswers: withReviews(
        [
          { phaseId: 'review', answers: { feasible: 'yes' } },
          { phaseId: 'shortlist', answers: { feasible: 'no' } },
        ],
        [reviewPhase, shortlistPhase],
      ),
    });

    const row = parseSingleRow(csv);
    expect(row['Review: Feasible']).toBe('Yes');
    expect(row['Shortlist: Feasible']).toBe('No');
  });

  it('adds no columns for a phase that has a rubric but no submitted review', async () => {
    const csv = await generateCsvFromLookups({
      sourcesByProposalId: noSources,
      ...linksWithoutReviews,
      proposals: [makeProposal()],
      reviewAnswers: withReviews(
        [{ phaseId: 'review', answers: { feasible: 'yes' } }],
        [
          reviewPhase,
          {
            phaseId: 'voting',
            name: 'Voting',
            rubricTemplate: rubric,
            fieldKeys: allFieldKeys,
          },
        ],
      ),
    });

    const [headers = []] = parseCsv(csv);
    expect(headers.some((header) => header.startsWith('Voting:'))).toBe(false);
  });

  it('disambiguates two phases with the same name', async () => {
    const csv = await generateCsvFromLookups({
      sourcesByProposalId: noSources,
      ...linksWithoutReviews,
      proposals: [makeProposal()],
      reviewAnswers: withReviews(
        [
          { phaseId: 'review', answers: { feasible: 'yes' } },
          { phaseId: 'review-2', answers: { feasible: 'no' } },
        ],
        [
          reviewPhase,
          {
            phaseId: 'review-2',
            name: 'Review',
            rubricTemplate: rubric,
            fieldKeys: allFieldKeys,
          },
        ],
      ),
    });

    const [headers = []] = parseCsv(csv);
    expect(new Set(headers).size).toBe(headers.length);

    const row = parseSingleRow(csv);
    expect(row['Review: Feasible']).toBe('Yes');
    expect(row['Review: Feasible (review-2.feasible)']).toBe('No');
  });

  it('writes an answer whose shape the rubric does not expect as raw text, not as an empty cell', async () => {
    const csv = await generateCsvFromLookups({
      sourcesByProposalId: noSources,
      ...linksWithoutReviews,
      proposals: [makeProposal()],
      reviewAnswers: withReviews([
        { phaseId: 'review', answers: { feasible: { unexpected: true } } },
      ]),
    });

    expect(parseSingleRow(csv)['Review: Feasible']).toBe('{"unexpected":true}');
  });

  it('gives a proposal without reviews empty review cells', async () => {
    const csv = await generateCsvFromLookups({
      sourcesByProposalId: noSources,
      ...linksWithoutReviews,
      proposals: [makeProposal(), makeProposal({ id: 'proposal-2' })],
      reviewAnswers: withReviews([
        { phaseId: 'review', answers: { feasible: 'yes' } },
      ]),
    });

    const [headers = [], , secondRow = []] = parseCsv(csv);
    expect(secondRow[headers.indexOf('Review: Feasible')]).toBe('');
  });

  it('writes the answers of a developed proposal first, then those of each source in edge order', async () => {
    const csv = await generateProposalsCsv({
      rows: [
        {
          proposal: makeProposal(),
          reviews: [
            { phaseId: 'review', answers: { topic: ['topic-library'] } },
          ],
          hasSubmittedReview: true,
          sources: [
            {
              id: 'source-a',
              profileId: 'profile-a',
              reviews: [
                { phaseId: 'review', answers: { topic: ['topic-roads'] } },
              ],
              hasSubmittedReview: true,
            },
            {
              id: 'source-b',
              profileId: 'profile-b',
              reviews: [
                {
                  phaseId: 'review',
                  answers: { topic: ['topic-parks', 'topic-library'] },
                },
              ],
              hasSubmittedReview: true,
            },
          ],
        },
      ],
      reviewPhases: [reviewPhase],
      getProposalUrl,
      getProposalReviewsUrl,
    });

    expect(parseSingleRow(csv)['Review: Topic']).toBe('Library, Roads, Parks');
  });

  it('writes the same file as before when no proposal has a submitted review', async () => {
    const proposals = [makeProposal()];

    const csv = await generateCsvFromLookups({
      sourcesByProposalId: noSources,
      ...linksWithoutReviews,
      proposals,
      reviewAnswers: withReviews([]),
    });

    expect(csv).toBe(await generateCsv(proposals));
  });

  it('writes the same file as before when the instance has no rubric template', async () => {
    const proposals = [makeProposal()];

    const csv = await generateCsvFromLookups({
      sourcesByProposalId: noSources,
      ...linksWithoutReviews,
      proposals,
      reviewAnswers: withReviews(
        [{ phaseId: 'review', answers: { feasible: 'yes' } }],
        [],
      ),
    });

    expect(csv).toBe(await generateCsv(proposals));
  });
});

describe('generateProposalsCsv header row', () => {
  const proposalColumns = [
    'Proposal ID',
    'Code',
    'Title',
    'Description',
    'Budget',
    'Currency',
    'Categories',
    'Address',
    'Latitude',
    'Longitude',
    'Status',
    'Submitted By',
    'Profile ID',
    'Likes',
    'Comments',
    'Followers',
    'Created At',
    'Updated At',
  ];

  const rubric: RubricTemplateSchema = {
    type: 'object',
    properties: {
      feasible: { type: 'string', title: 'Feasible', 'x-format': 'dropdown' },
      notes: { type: 'string', title: 'Notes', 'x-format': 'long-text' },
    },
    'x-field-order': ['feasible', 'notes'],
  };

  it('writes the proposal columns and custom fields first, then the proposal links, then the review answers and review links', async () => {
    const csv = await generateCsvFromLookups({
      proposals: [makeProposal()],
      reviewAnswers: {
        phases: [
          {
            phaseId: 'review',
            name: 'Review',
            rubricTemplate: rubric,
            fieldKeys: ['feasible'],
          },
        ],
        reviewsByProposalId: new Map([
          ['proposal-1', [{ phaseId: 'review', answers: { feasible: 'yes' } }]],
        ]),
      },
      sourcesByProposalId: noSources,
      ...linksWithoutReviews,
    });

    const [headers = []] = parseCsv(csv);
    expect(headers).toEqual([
      ...proposalColumns,
      'Proposal summary',
      'Proposal Link',
      'Contributing Proposal Links',
      'Review: Feasible',
      'Review Links',
    ]);
  });

  it('keeps the proposal columns and custom fields in place, and appends only the three link columns, when nothing is reviewed or developed', async () => {
    const csv = await generateCsv([
      makeProposal({
        shortCode: 214,
        proposalData: { category: [], attachmentIds: [] },
        documentContent: {
          type: 'json',
          fragments: {
            summary: paragraph('Protected lanes from 1st to 9th.'),
          },
        },
      }),
    ]);

    const [headers = [], values = []] = parseCsv(csv);
    expect(headers).toEqual([
      ...proposalColumns,
      'Proposal summary',
      'Proposal Link',
      'Contributing Proposal Links',
      'Review Links',
    ]);
    expect(values.slice(0, proposalColumns.length + 1)).toEqual([
      'proposal-1',
      '214',
      'Bike lanes on Main St',
      'Protected lanes from 1st to 9th.',
      '',
      '',
      '',
      '',
      '',
      '',
      'submitted',
      'Ada Lovelace',
      'profile-1',
      '0',
      '0',
      '0',
      '2026-01-01T00:00:00.000Z',
      '2026-01-01T00:00:00.000Z',
      'Protected lanes from 1st to 9th.',
    ]);
  });
});
