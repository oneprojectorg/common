import { parse } from 'csv-parse/sync';
import { describe, expect, it } from 'vitest';

import type { FormJsonSchema } from '../types';
import {
  type ProposalExportRow,
  type ProposalForExport,
  generateProposalsCsv,
} from './generateProposalsCsv';
import { getProposalExportFields } from './getProposalExportFields';
import type {
  ReviewPhaseForExport,
  SubmittedReviewAnswers,
} from './listReviewAnswersForExport';

/**
 * The Simple Voting template, trimmed to the fields the CSV reads. The long
 * text field is `summary` — there is no `description` property on any current
 * template, which is the crux of the bug these tests pin down.
 */
const formSchema: FormJsonSchema = {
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
  formSchema,
  documentContent: undefined,
};

const makeProposal = (
  overrides: Partial<ProposalForExport> = {},
): ProposalForExport => ({ ...baseProposal, ...overrides });

const rubric: FormJsonSchema = {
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
    notes: { type: 'string', title: 'Notes' },
  },
  'x-field-order': ['feasible', 'topic', 'notes'],
};

const makeReviewPhase = (
  overrides: Partial<ReviewPhaseForExport> = {},
): ReviewPhaseForExport => ({
  phaseId: 'review',
  name: 'Review',
  reviewFormSchema: rubric,
  fieldKeys: ['feasible', 'topic', 'notes'],
  ...overrides,
});

const makeReview = (
  overrides: Partial<SubmittedReviewAnswers> = {},
): SubmittedReviewAnswers => ({
  phaseId: 'review',
  answers: {},
  reviewerName: 'Grace Hopper',
  reviewerParticipantNumber: null,
  submittedAt: '2026-02-01T00:00:00.000Z',
  ...overrides,
});

const makeRow = (
  overrides: Partial<ProposalExportRow> = {},
): ProposalExportRow => ({
  proposal: makeProposal(),
  reviews: [],
  hasSubmittedReview: false,
  sources: [],
  ...overrides,
});

const makeSourceEntry = ({
  id,
  reviews = [],
  hasSubmittedReview = reviews.length > 0,
}: {
  id: string;
  reviews?: SubmittedReviewAnswers[];
  hasSubmittedReview?: boolean;
}): ProposalExportRow['sources'][number] => ({
  proposal: makeProposal({ id, profileId: `profile-${id}` }),
  reviews,
  hasSubmittedReview,
});

const getProposalUrl = (proposalProfileId: string) =>
  `https://app.example.test/decisions/sample-process/proposal/${proposalProfileId}`;

const getProposalReviewsUrl = (proposalProfileId: string) =>
  `${getProposalUrl(proposalProfileId)}/reviews`;

const generateCsvFromRows = ({
  rows,
  reviewPhases = [],
  includePhasesWithoutReviews = false,
  includeReviews,
  includeSources,
  proposalFields,
}: {
  rows: ProposalExportRow[];
  reviewPhases?: ReviewPhaseForExport[];
  includePhasesWithoutReviews?: boolean;
  includeReviews?: boolean;
  includeSources?: boolean;
  proposalFields?: string[];
}) =>
  generateProposalsCsv({
    rows,
    reviewPhases,
    includePhasesWithoutReviews,
    includeReviews,
    includeSources,
    proposalFields,
    getProposalUrl,
    getProposalReviewsUrl,
  });

const generateCsv = (proposals: ProposalForExport[]) =>
  generateCsvFromRows({
    rows: proposals.map((proposal) => makeRow({ proposal })),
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

const parseRows = (csv: string): Record<string, string>[] => {
  const [headers = [], ...rows] = parseCsv(csv);
  return rows.map((values) =>
    Object.fromEntries(headers.map((header, i) => [header, values[i] ?? ''])),
  );
};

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
        formSchema: null,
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

  it('exports an anonymous author as their participant number only', async () => {
    const csv = await generateCsv([
      makeProposal({ submittedBy: { name: '', participantNumber: 4821 } }),
    ]);

    const row = parseSingleRow(csv);
    expect(row['Submitted By']).toBe('');
    expect(row['Participant Number']).toBe('4821');
  });

  it('leaves the participant number empty for a named author', async () => {
    const csv = await generateCsv([makeProposal()]);

    const row = parseSingleRow(csv);
    expect(row['Submitted By']).toBe('Ada Lovelace');
    expect(row['Participant Number']).toBe('');
  });
});

describe('generateProposalsCsv budget/category/location columns', () => {
  const templateWithResolvableFields: FormJsonSchema = {
    ...formSchema,
    properties: {
      ...formSchema.properties,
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

  const templateWithLocationNote: FormJsonSchema = {
    ...templateWithResolvableFields,
    properties: {
      ...templateWithResolvableFields.properties,
      location: {
        type: 'object',
        title: 'Location',
        'x-format': 'location',
        properties: { note: { type: 'string' } },
      },
    },
  };

  // Legacy numeric budget schema: it can only ever resolve a bare amount
  // (no currency), and a fragment that fails to parse into a real amount
  // resolves to `0` via `extractBudgetValue` — the same value a
  // genuinely-zero budget would produce.
  const templateWithLegacyBudget: FormJsonSchema = {
    ...formSchema,
    properties: {
      ...formSchema.properties,
      budget: { type: 'number', title: 'Budget', 'x-format': 'money' },
    },
  };

  it('resolves budget/category/location from the live document over a stale snapshot', async () => {
    const csv = await generateCsv([
      makeProposal({
        formSchema: templateWithResolvableFields,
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
        formSchema: templateWithResolvableFields,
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
    const templateWithUntypedCategory: FormJsonSchema = {
      ...formSchema,
      properties: {
        ...formSchema.properties,
        // No `x-format` — the fragment falls through `assembleProposalData`'s
        // generic JSON-parse branch, which can resolve to a number rather
        // than a string or array.
        category: { type: 'string', title: 'Category' },
      },
    };

    const csv = await generateCsv([
      makeProposal({
        formSchema: templateWithUntypedCategory,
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
    const templateWithMultiCategory: FormJsonSchema = {
      ...formSchema,
      properties: {
        ...formSchema.properties,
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
        formSchema: templateWithMultiCategory,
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
        formSchema: templateWithLegacyBudget,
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
        formSchema: templateWithLegacyBudget,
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
        formSchema: templateWithResolvableFields,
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
        formSchema: templateWithResolvableFields,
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

  it('writes the snapshot location note to the Location Note column', async () => {
    const csv = await generateCsv([
      makeProposal({
        formSchema: templateWithLocationNote,
        proposalData: {
          category: [],
          location: {
            lat: 1,
            lng: 1,
            address: '456 Elm St',
            note: 'Across the full district',
          },
          attachmentIds: [],
        },
      }),
    ]);

    expect(parseSingleRow(csv)['Location Note']).toBe(
      'Across the full district',
    );
  });

  it('takes the location note from the live document when the snapshot has none', async () => {
    const csv = await generateCsv([
      makeProposal({
        formSchema: templateWithLocationNote,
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
              '{"lat":1,"lng":1,"address":"456 Elm St","note":"A section of this road"}',
            ),
          },
        },
      }),
    ]);

    expect(parseSingleRow(csv)['Location Note']).toBe('A section of this road');
  });

  it('leaves the location note empty when the author cleared it in the live document', async () => {
    const csv = await generateCsv([
      makeProposal({
        formSchema: templateWithLocationNote,
        proposalData: {
          category: [],
          location: {
            lat: 1,
            lng: 1,
            address: '456 Elm St',
            note: 'stale-snapshot-note',
          },
          attachmentIds: [],
        },
        documentContent: {
          type: 'json',
          fragments: {
            summary: paragraph('Protected lanes from 1st to 9th.'),
            location: paragraph('{"lat":1,"lng":1,"address":"456 Elm St"}'),
          },
        },
      }),
    ]);

    expect(parseSingleRow(csv)['Location Note']).toBe('');
  });

  it('writes an empty location note when the template collects a note but the proposal has no location', async () => {
    const row = parseSingleRow(
      await generateCsv([
        makeProposal({ formSchema: templateWithLocationNote }),
      ]),
    );

    expect(row).toHaveProperty('Location Note', '');
  });

  it('has no Location Note column when no template collects a note', async () => {
    const csv = await generateCsv([
      makeProposal({
        formSchema: templateWithResolvableFields,
        proposalData: {
          category: [],
          location: { lat: 1, lng: 1, note: 'stale-snapshot-note' },
          attachmentIds: [],
        },
      }),
    ]);

    const [headers = []] = parseCsv(csv);
    expect(headers).not.toContain('Location Note');
  });

  it('has the Location Note column when one of the exported templates collects a note', async () => {
    const rows = parseRows(
      await generateCsv([
        makeProposal({ id: 'without-note' }),
        makeProposal({
          id: 'with-note',
          formSchemaId: 'note-template',
          formSchema: templateWithLocationNote,
          proposalData: {
            category: [],
            location: { lat: 1, lng: 1, note: 'Across the full district' },
            attachmentIds: [],
          },
        }),
      ]),
    );

    expect(rows.map((row) => row['Location Note'])).toEqual([
      '',
      'Across the full district',
    ]);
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
  const templateWithCustomFields: FormJsonSchema = {
    ...formSchema,
    properties: {
      ...formSchema.properties,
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
  const templateWithTwoTextFields: FormJsonSchema = {
    ...formSchema,
    properties: {
      ...formSchema.properties,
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
        formSchema: templateWithTwoTextFields,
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
        formSchema: templateWithCustomFields,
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
        formSchema: templateWithCustomFields,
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
    const templateWithStatusField: FormJsonSchema = {
      ...formSchema,
      properties: {
        ...formSchema.properties,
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
        formSchema: templateWithStatusField,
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
    const templateWithDuplicateTitles: FormJsonSchema = {
      ...formSchema,
      properties: {
        ...formSchema.properties,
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
        formSchema: templateWithDuplicateTitles,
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
    const templateWithChainedCollision: FormJsonSchema = {
      ...formSchema,
      properties: {
        ...formSchema.properties,
        c: { type: 'string', title: 'Notes (b)', 'x-format': 'short-text' },
        a: { type: 'string', title: 'Notes', 'x-format': 'short-text' },
        b: { type: 'string', title: 'Notes', 'x-format': 'short-text' },
      },
      'x-field-order': ['title', 'budget', 'summary', 'c', 'a', 'b'],
    };

    const csv = await generateCsv([
      makeProposal({
        formSchema: templateWithChainedCollision,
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
    const templateWithRadioField: FormJsonSchema = {
      ...formSchema,
      properties: {
        ...formSchema.properties,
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
        formSchema: templateWithRadioField,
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

describe('generateProposalsCsv custom field named like a fixed column', () => {
  it('given a template field keyed Code, then the fixed Code column keeps the short code and the field gets its own disambiguated column', async () => {
    const templateWithCodeField: FormJsonSchema = {
      ...formSchema,
      properties: {
        ...formSchema.properties,
        Code: { type: 'string', title: 'Code', 'x-format': 'short-text' },
      },
      'x-field-order': ['title', 'budget', 'summary', 'Code'],
    };

    const row = parseSingleRow(
      await generateCsv([
        makeProposal({
          shortCode: 214,
          formSchema: templateWithCodeField,
          proposalData: { title: 'Lighting', Code: 'custom answer' },
        }),
      ]),
    );

    expect(row['Code']).toBe('214');
    expect(row['Code (Code)']).toBe('custom answer');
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
    'Participant Number',
    'Profile ID',
    'Likes',
    'Comments',
    'Followers',
    'Created At',
    'Updated At',
  ];

  it('writes the proposal columns and custom fields, then the proposal links, then one column per requested rubric field, then the review links', async () => {
    const csv = await generateCsvFromRows({
      rows: [
        makeRow({
          reviews: [
            makeReview({ phaseId: 'review', answers: { feasible: 'yes' } }),
          ],
        }),
      ],
      reviewPhases: [makeReviewPhase({ fieldKeys: ['feasible', 'notes'] })],
    });

    const [headers = []] = parseCsv(csv);
    expect(headers).toEqual([
      ...proposalColumns,
      'Proposal summary',
      'Proposal Link',
      'Contributing Proposal Links',
      'Review: Feasible',
      'Review: Notes',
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
      '',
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

describe('generateProposalsCsv link columns', () => {
  it('links the row, each contributing proposal in the given order, and the reviews pages of those with a submitted review', async () => {
    const csv = await generateCsvFromRows({
      rows: [
        makeRow({
          proposal: makeProposal({ profileId: 'profile-7' }),
          hasSubmittedReview: true,
          sources: [
            makeSourceEntry({ id: 'source-b', hasSubmittedReview: true }),
            makeSourceEntry({ id: 'source-a', hasSubmittedReview: false }),
          ],
        }),
      ],
    });

    const row = parseSingleRow(csv);
    expect(row['Proposal Link']).toBe(
      'https://app.example.test/decisions/sample-process/proposal/profile-7',
    );
    expect(row['Contributing Proposal Links']).toBe(
      [
        'https://app.example.test/decisions/sample-process/proposal/profile-source-b',
        'https://app.example.test/decisions/sample-process/proposal/profile-source-a',
      ].join(', '),
    );
    expect(row['Review Links']).toBe(
      [
        'https://app.example.test/decisions/sample-process/proposal/profile-7/reviews',
        'https://app.example.test/decisions/sample-process/proposal/profile-source-b/reviews',
      ].join(', '),
    );
  });

  it('leaves the link and review answer cells empty for a proposal without sources or submitted reviews', async () => {
    const csv = await generateCsvFromRows({
      rows: [
        makeRow({
          reviews: [
            makeReview({ phaseId: 'review', answers: { feasible: 'yes' } }),
          ],
          hasSubmittedReview: true,
          sources: [
            makeSourceEntry({ id: 'source-a', hasSubmittedReview: true }),
          ],
        }),
        makeRow({
          proposal: makeProposal({ id: 'proposal-2', profileId: 'profile-2' }),
        }),
      ],
      reviewPhases: [makeReviewPhase()],
    });

    const [headers = [], , secondRow = []] = parseCsv(csv);
    const getCell = (header: string) => secondRow[headers.indexOf(header)];
    expect(getCell('Contributing Proposal Links')).toBe('');
    expect(getCell('Review: Feasible')).toBe('');
    expect(getCell('Review Links')).toBe('');
  });
});

describe('generateProposalsCsv review links column', () => {
  const reviewedRow = makeRow({
    hasSubmittedReview: true,
    reviews: [makeReview({ answers: { feasible: 'yes' } })],
    sources: [makeSourceEntry({ id: 'source-a', hasSubmittedReview: true })],
  });
  const getHeaders = (csv: string): string[] => parseCsv(csv)[0] ?? [];

  it('writes no review links column when the export names an empty list of review fields, also with the sources', async () => {
    // What `listProposalExportRows` returns for `reviewFields: []`.
    const withoutReviews = {
      rows: [reviewedRow],
      reviewPhases: [],
      includePhasesWithoutReviews: true,
      proposalFields: ['title'],
    };

    expect(getHeaders(await generateCsvFromRows(withoutReviews))).toEqual([
      'Title',
    ]);
    expect(
      getHeaders(
        await generateCsvFromRows({ ...withoutReviews, includeSources: true }),
      ),
    ).not.toContain('Review Links');
  });

  it('writes the review links column last when the export has a row per review', async () => {
    const csv = await generateCsvFromRows({
      rows: [makeRow({ hasSubmittedReview: true })],
      reviewPhases: [],
      includePhasesWithoutReviews: true,
      includeReviews: true,
      proposalFields: ['title'],
    });

    expect(getHeaders(csv)).toEqual([
      'Title',
      'Record',
      'Review Phase',
      'Reviewer',
      'Reviewer Participant Number',
      'Reviewed At',
      'Review Links',
    ]);
  });

  it('writes the review links column last when the export names review fields that a rubric has', async () => {
    const csv = await generateCsvFromRows({
      rows: [reviewedRow],
      reviewPhases: [makeReviewPhase({ fieldKeys: ['feasible'] })],
      includePhasesWithoutReviews: true,
      proposalFields: ['title'],
    });

    expect(getHeaders(csv)).toEqual([
      'Title',
      'Review: Feasible',
      'Review Links',
    ]);
  });

  it('writes the review links column when the export does not name the review fields, also when no phase has a rubric', async () => {
    const csv = await generateCsvFromRows({
      rows: [reviewedRow],
      reviewPhases: [],
      includePhasesWithoutReviews: false,
      proposalFields: ['title'],
    });

    expect(getHeaders(csv)).toEqual(['Title', 'Review Links']);
  });
});

describe('generateProposalsCsv review answer columns', () => {
  it('writes a multi-select answer as its option titles', async () => {
    const csv = await generateCsvFromRows({
      rows: [
        makeRow({
          reviews: [
            makeReview({
              phaseId: 'review',
              answers: { topic: ['topic-parks', 'topic-roads'] },
            }),
          ],
        }),
      ],
      reviewPhases: [makeReviewPhase()],
    });

    expect(parseSingleRow(csv)['Review: Topic']).toBe('Parks, Roads');
  });

  it('joins the distinct answers of two reviewers into one cell', async () => {
    const csv = await generateCsvFromRows({
      rows: [
        makeRow({
          reviews: [
            makeReview({
              phaseId: 'review',
              answers: {
                feasible: 'yes',
                topic: ['topic-parks', 'topic-roads'],
                notes: 'Needs a site visit.',
              },
            }),
            makeReview({
              phaseId: 'review',
              answers: {
                feasible: 'no',
                topic: ['topic-roads', 'topic-library'],
                notes: 'Cost is too high.',
              },
            }),
          ],
        }),
      ],
      reviewPhases: [makeReviewPhase()],
    });

    const row = parseSingleRow(csv);
    expect(row['Review: Feasible']).toBe('Yes, No');
    expect(row['Review: Topic']).toBe('Parks, Roads, Library');
    expect(row['Review: Notes']).toBe('Needs a site visit.\nCost is too high.');
  });

  it('keeps the answers of two phases in their own columns, also when the phases share a name', async () => {
    const csv = await generateCsvFromRows({
      rows: [
        makeRow({
          reviews: [
            makeReview({ phaseId: 'review', answers: { feasible: 'yes' } }),
            makeReview({ phaseId: 'review-2', answers: { feasible: 'no' } }),
          ],
        }),
      ],
      reviewPhases: [
        makeReviewPhase(),
        makeReviewPhase({ phaseId: 'review-2' }),
      ],
    });

    const [headers = []] = parseCsv(csv);
    expect(new Set(headers).size).toBe(headers.length);

    const row = parseSingleRow(csv);
    expect(row['Review: Feasible']).toBe('Yes');
    expect(row['Review: Feasible (review-2.feasible)']).toBe('No');
  });

  it('adds no columns for a phase without a submitted review when the fields are not named, so the file is the same as before when no phase has one', async () => {
    const reviewPhases = [
      makeReviewPhase(),
      makeReviewPhase({ phaseId: 'voting', name: 'Voting' }),
    ];

    const [headers = []] = parseCsv(
      await generateCsvFromRows({
        rows: [
          makeRow({
            reviews: [
              makeReview({ phaseId: 'review', answers: { feasible: 'yes' } }),
            ],
          }),
        ],
        reviewPhases,
      }),
    );
    expect(headers).toContain('Review: Feasible');
    expect(headers.some((header) => header.startsWith('Voting:'))).toBe(false);

    expect(await generateCsvFromRows({ rows: [makeRow()], reviewPhases })).toBe(
      await generateCsv([makeProposal()]),
    );
  });

  it('adds empty columns for a phase without a submitted review when the fields are named', async () => {
    const csv = await generateCsvFromRows({
      rows: [
        makeRow({
          reviews: [
            makeReview({ phaseId: 'review', answers: { feasible: 'yes' } }),
          ],
        }),
      ],
      reviewPhases: [
        makeReviewPhase(),
        makeReviewPhase({
          phaseId: 'voting',
          name: 'Voting',
          fieldKeys: ['feasible'],
        }),
      ],
      includePhasesWithoutReviews: true,
    });

    const row = parseSingleRow(csv);
    expect(row['Review: Feasible']).toBe('Yes');
    expect(row['Voting: Feasible']).toBe('');
  });

  it('writes an answer whose shape the rubric does not expect as raw text, not as an empty cell', async () => {
    const csv = await generateCsvFromRows({
      rows: [
        makeRow({
          reviews: [
            makeReview({
              phaseId: 'review',
              answers: { feasible: { unexpected: true } },
            }),
          ],
        }),
      ],
      reviewPhases: [makeReviewPhase()],
    });

    expect(parseSingleRow(csv)['Review: Feasible']).toBe('{"unexpected":true}');
  });

  it('writes the answers of a developed proposal first, then those of each source in edge order', async () => {
    const csv = await generateCsvFromRows({
      rows: [
        makeRow({
          reviews: [
            makeReview({
              phaseId: 'review',
              answers: { topic: ['topic-library'] },
            }),
          ],
          sources: [
            makeSourceEntry({
              id: 'source-a',
              reviews: [
                makeReview({
                  phaseId: 'review',
                  answers: { topic: ['topic-roads'] },
                }),
              ],
            }),
            makeSourceEntry({
              id: 'source-b',
              reviews: [
                makeReview({
                  phaseId: 'review',
                  answers: { topic: ['topic-parks', 'topic-library'] },
                }),
              ],
            }),
          ],
        }),
      ],
      reviewPhases: [makeReviewPhase()],
    });

    expect(parseSingleRow(csv)['Review: Topic']).toBe('Library, Roads, Parks');
  });
});

describe('generateProposalsCsv answer formatting', () => {
  it('writes money as amount and currency, a location without an address as its point, and any other value as text', async () => {
    const answerRubric: FormJsonSchema = {
      type: 'object',
      properties: {
        cost: { type: 'object', title: 'Cost', 'x-format': 'money' },
        badCost: { type: 'object', title: 'Bad Cost', 'x-format': 'money' },
        site: { type: 'object', title: 'Site', 'x-format': 'location' },
        flag: { type: 'boolean', title: 'Flag' },
        extra: { type: 'object', title: 'Extra' },
      },
      'x-field-order': ['cost', 'badCost', 'site', 'flag', 'extra'],
    };
    const csv = await generateCsvFromRows({
      rows: [
        makeRow({
          reviews: [
            makeReview({
              answers: {
                cost: { amount: 1200, currency: 'USD' },
                badCost: { amount: 'many' },
                site: { lat: 39.96, lng: -83 },
                flag: true,
                extra: { note: 'x' },
              },
            }),
          ],
        }),
      ],
      reviewPhases: [
        makeReviewPhase({
          reviewFormSchema: answerRubric,
          fieldKeys: ['cost', 'badCost', 'site', 'flag', 'extra'],
        }),
      ],
    });

    const row = parseSingleRow(csv);
    expect([
      row['Review: Cost'],
      row['Review: Bad Cost'],
      row['Review: Site'],
      row['Review: Flag'],
      row['Review: Extra'],
    ]).toEqual([
      '1200 USD',
      '{"amount":"many"}',
      '39.96, -83',
      'true',
      '{"note":"x"}',
    ]);
  });
});

describe('generateProposalsCsv review rows', () => {
  it("writes one row per review after the proposal and link columns, repeating the proposal cells and holding only that review's answers", async () => {
    const csv = await generateCsvFromRows({
      rows: [
        makeRow({
          hasSubmittedReview: true,
          reviews: [
            makeReview({
              answers: { feasible: 'yes', topic: ['topic-parks'] },
              reviewerName: 'Grace Hopper',
              submittedAt: '2026-02-01T00:00:00.000Z',
            }),
            makeReview({
              answers: { feasible: 'no', topic: ['topic-roads'] },
              reviewerName: 'Alan Turing',
              submittedAt: '2026-02-02T00:00:00.000Z',
            }),
          ],
        }),
      ],
      reviewPhases: [makeReviewPhase({ fieldKeys: ['feasible', 'topic'] })],
      includeReviews: true,
    });

    const [headers = []] = parseCsv(csv);
    expect(headers.slice(headers.indexOf('Proposal Link'))).toEqual([
      'Proposal Link',
      'Contributing Proposal Links',
      'Record',
      'Review Phase',
      'Reviewer',
      'Reviewer Participant Number',
      'Reviewed At',
      'Review: Feasible',
      'Review: Topic',
      'Review Links',
    ]);

    const rows = parseRows(csv);
    expect(
      rows.map((row) => [
        row['Proposal ID'],
        row.Title,
        row.Record,
        row['Review Phase'],
        row.Reviewer,
        row['Reviewed At'],
        row['Review: Feasible'],
        row['Review: Topic'],
      ]),
    ).toEqual([
      [
        'proposal-1',
        'Bike lanes on Main St',
        'Review',
        'Review',
        'Grace Hopper',
        '2026-02-01T00:00:00.000Z',
        'Yes',
        'Parks',
      ],
      [
        'proposal-1',
        'Bike lanes on Main St',
        'Review',
        'Review',
        'Alan Turing',
        '2026-02-02T00:00:00.000Z',
        'No',
        'Roads',
      ],
    ]);
  });

  it('writes an anonymous reviewer as their participant number and no name', async () => {
    const csv = await generateCsvFromRows({
      rows: [
        makeRow({
          reviews: [
            makeReview({
              answers: { feasible: 'yes' },
              reviewerName: '',
              reviewerParticipantNumber: 4821,
            }),
          ],
        }),
      ],
      reviewPhases: [makeReviewPhase({ fieldKeys: ['feasible'] })],
      includeReviews: true,
    });

    expect(parseRows(csv)[0]).toMatchObject({
      Reviewer: '',
      'Reviewer Participant Number': '4821',
    });
  });

  it('keeps one Proposal row with empty review cells for a proposal without a submitted review', async () => {
    const csv = await generateCsvFromRows({
      rows: [
        makeRow({
          reviews: [makeReview({ answers: { feasible: 'yes' } })],
        }),
        makeRow({
          proposal: makeProposal({ id: 'proposal-2', profileId: 'profile-2' }),
        }),
      ],
      reviewPhases: [makeReviewPhase({ fieldKeys: ['feasible'] })],
      includeReviews: true,
    });

    const rows = parseRows(csv);
    expect(rows.map((row) => row['Proposal ID'])).toEqual([
      'proposal-1',
      'proposal-2',
    ]);
    expect(rows[1]).toMatchObject({
      Record: 'Proposal',
      'Review Phase': '',
      Reviewer: '',
      'Reviewed At': '',
      'Review: Feasible': '',
    });
  });

  it('writes the own review rows first, then one row per review of each source in edge order, without source columns', async () => {
    const csv = await generateCsvFromRows({
      rows: [
        makeRow({
          reviews: [
            makeReview({ answers: { feasible: 'yes' }, reviewerName: 'Own' }),
          ],
          sources: [
            makeSourceEntry({
              id: 'source-b',
              reviews: [
                makeReview({
                  answers: { feasible: 'no' },
                  reviewerName: 'First',
                }),
              ],
            }),
            makeSourceEntry({ id: 'source-c' }),
            makeSourceEntry({
              id: 'source-a',
              reviews: [
                makeReview({
                  answers: { feasible: 'yes' },
                  reviewerName: 'Second',
                }),
              ],
            }),
          ],
        }),
        makeRow({
          proposal: makeProposal({ id: 'proposal-2', profileId: 'profile-2' }),
          sources: [makeSourceEntry({ id: 'source-d' })],
        }),
      ],
      reviewPhases: [makeReviewPhase({ fieldKeys: ['feasible'] })],
      includeReviews: true,
    });

    const [headers = []] = parseCsv(csv);
    expect(headers).not.toContain('Contributing Proposal: Proposal ID');
    expect(
      parseRows(csv).map((row) => [
        row['Proposal ID'],
        row.Record,
        row.Reviewer,
        row['Review: Feasible'],
      ]),
    ).toEqual([
      ['proposal-1', 'Review', 'Own', 'Yes'],
      ['proposal-1', 'Review', 'First', 'No'],
      ['proposal-1', 'Review', 'Second', 'Yes'],
      ['proposal-2', 'Proposal', '', ''],
    ]);
  });

  it("fills only the answer columns of the review's own phase when two phases have different rubrics", async () => {
    const votingRubric: FormJsonSchema = {
      type: 'object',
      properties: { score: { type: 'string', title: 'Score' } },
      'x-field-order': ['score'],
    };
    const csv = await generateCsvFromRows({
      rows: [
        makeRow({
          reviews: [
            makeReview({ phaseId: 'review', answers: { feasible: 'yes' } }),
            makeReview({ phaseId: 'voting', answers: { score: '4' } }),
          ],
        }),
      ],
      reviewPhases: [
        makeReviewPhase({ fieldKeys: ['feasible'] }),
        makeReviewPhase({
          phaseId: 'voting',
          name: 'Voting',
          reviewFormSchema: votingRubric,
          fieldKeys: ['score'],
        }),
      ],
      includeReviews: true,
    });

    expect(
      parseRows(csv).map((row) => [
        row['Review Phase'],
        row['Review: Feasible'],
        row['Voting: Score'],
      ]),
    ).toEqual([
      ['Review', 'Yes', ''],
      ['Voting', '', '4'],
    ]);
  });
});

describe('generateProposalsCsv source rows', () => {
  const sourceTemplate: FormJsonSchema = {
    type: 'object',
    properties: {
      title: { type: 'string', title: 'Idea title', 'x-format': 'short-text' },
      impact: {
        type: 'string',
        title: 'Expected impact',
        'x-format': 'long-text',
      },
    },
    'x-field-order': ['title', 'impact'],
  };

  const makeSource = ({
    id,
    title,
    reviews = [],
  }: {
    id: string;
    title: string;
    reviews?: SubmittedReviewAnswers[];
  }): ProposalExportRow['sources'][number] => ({
    proposal: makeProposal({
      id,
      profileId: `profile-${id}`,
      formSchemaId: 'source-template',
      profile: { name: title },
      proposalData: {
        category: [],
        attachmentIds: [],
        impact: `Impact of ${title}`,
      },
      formSchema: sourceTemplate,
    }),
    reviews,
    hasSubmittedReview: reviews.length > 0,
  });

  it('writes the source columns after the proposal links, every proposal column and the source template fields with a prefixed header', async () => {
    const csv = await generateCsvFromRows({
      rows: [
        makeRow({ sources: [makeSource({ id: 'source-a', title: 'A' })] }),
      ],
      reviewPhases: [makeReviewPhase({ fieldKeys: ['feasible'] })],
      includePhasesWithoutReviews: true,
      includeSources: true,
    });

    const [headers = []] = parseCsv(csv);
    expect(headers.slice(headers.indexOf('Proposal Link'))).toEqual([
      'Proposal Link',
      'Contributing Proposal Links',
      'Contributing Proposal: Proposal ID',
      'Contributing Proposal: Code',
      'Contributing Proposal: Title',
      'Contributing Proposal: Description',
      'Contributing Proposal: Budget',
      'Contributing Proposal: Currency',
      'Contributing Proposal: Categories',
      'Contributing Proposal: Address',
      'Contributing Proposal: Latitude',
      'Contributing Proposal: Longitude',
      'Contributing Proposal: Status',
      'Contributing Proposal: Submitted By',
      'Contributing Proposal: Participant Number',
      'Contributing Proposal: Profile ID',
      'Contributing Proposal: Likes',
      'Contributing Proposal: Comments',
      'Contributing Proposal: Followers',
      'Contributing Proposal: Created At',
      'Contributing Proposal: Updated At',
      'Contributing Proposal: Expected impact',
      'Review: Feasible',
      'Review Links',
    ]);
  });

  it('writes the prefixed Location Note column only when a source template collects a note', async () => {
    const noteTemplate: FormJsonSchema = {
      type: 'object',
      properties: {
        location: {
          type: 'object',
          'x-format': 'location',
          properties: { note: { type: 'string' } },
        },
      },
    };
    const source = makeSource({ id: 'source-a', title: 'A' });
    const sourceWithNote = {
      ...source,
      proposal: {
        ...source.proposal,
        formSchemaId: 'note-template',
        formSchema: noteTemplate,
        proposalData: {
          category: [],
          attachmentIds: [],
          location: { lat: 1, lng: 1, note: 'Across the full district' },
        },
      },
    };

    const sourceNoteRows = parseRows(
      await generateCsvFromRows({
        rows: [makeRow({ sources: [sourceWithNote] })],
        includeSources: true,
      }),
    );
    const [proposalNoteHeaders = []] = parseCsv(
      await generateCsvFromRows({
        rows: [
          makeRow({
            proposal: makeProposal({ formSchema: noteTemplate }),
            sources: [makeSource({ id: 'source-b', title: 'B' })],
          }),
        ],
        includeSources: true,
      }),
    );

    expect(sourceNoteRows[0]).toHaveProperty(
      'Contributing Proposal: Location Note',
      'Across the full district',
    );
    expect(sourceNoteRows[0]).not.toHaveProperty('Location Note');
    expect(proposalNoteHeaders).toContain('Location Note');
    expect(proposalNoteHeaders).not.toContain(
      'Contributing Proposal: Location Note',
    );
  });

  it('writes one row per source, repeating the proposal cells and the combined review answers', async () => {
    const csv = await generateCsvFromRows({
      rows: [
        makeRow({
          reviews: [makeReview({ answers: { feasible: 'yes' } })],
          sources: [
            makeSource({
              id: 'source-b',
              title: 'B',
              reviews: [makeReview({ answers: { feasible: 'no' } })],
            }),
            makeSource({ id: 'source-a', title: 'A' }),
          ],
        }),
      ],
      reviewPhases: [makeReviewPhase({ fieldKeys: ['feasible'] })],
      includeSources: true,
    });

    expect(
      parseRows(csv).map((row) => [
        row['Proposal ID'],
        row['Contributing Proposal: Proposal ID'],
        row['Contributing Proposal: Title'],
        row['Contributing Proposal: Expected impact'],
        row['Review: Feasible'],
      ]),
    ).toEqual([
      ['proposal-1', 'source-b', 'B', 'Impact of B', 'Yes, No'],
      ['proposal-1', 'source-a', 'A', 'Impact of A', 'Yes, No'],
    ]);
  });

  it('keeps one row with empty source cells for a proposal without sources', async () => {
    const csv = await generateCsvFromRows({
      rows: [
        makeRow({ sources: [makeSource({ id: 'source-a', title: 'A' })] }),
        makeRow({
          proposal: makeProposal({ id: 'proposal-2', profileId: 'profile-2' }),
        }),
      ],
      includeSources: true,
    });

    const rows = parseRows(csv);
    expect(rows.map((row) => row['Proposal ID'])).toEqual([
      'proposal-1',
      'proposal-2',
    ]);
    expect(rows[1]).toMatchObject({
      'Contributing Proposal: Proposal ID': '',
      'Contributing Proposal: Title': '',
      'Contributing Proposal: Expected impact': '',
    });
  });

  it('writes the own review rows first, then one row per review of each source, and one Proposal row for a source without a review', async () => {
    const csv = await generateCsvFromRows({
      rows: [
        makeRow({
          reviews: [
            makeReview({ answers: { feasible: 'yes' }, reviewerName: 'Own' }),
          ],
          sources: [
            makeSource({
              id: 'source-b',
              title: 'B',
              reviews: [
                makeReview({
                  answers: { feasible: 'no' },
                  reviewerName: 'First',
                }),
                makeReview({
                  answers: { feasible: 'yes' },
                  reviewerName: 'Second',
                }),
              ],
            }),
            makeSource({ id: 'source-a', title: 'A' }),
          ],
        }),
      ],
      reviewPhases: [makeReviewPhase({ fieldKeys: ['feasible'] })],
      includeReviews: true,
      includeSources: true,
    });

    expect(
      parseRows(csv).map((row) => [
        row['Proposal ID'],
        row['Contributing Proposal: Proposal ID'],
        row.Record,
        row.Reviewer,
        row['Review: Feasible'],
      ]),
    ).toEqual([
      ['proposal-1', '', 'Review', 'Own', 'Yes'],
      ['proposal-1', 'source-b', 'Review', 'First', 'No'],
      ['proposal-1', 'source-b', 'Review', 'Second', 'Yes'],
      ['proposal-1', 'source-a', 'Proposal', '', ''],
    ]);
  });

  it('writes only source rows for a proposal without own reviews, and one Proposal row for a proposal without reviews or sources', async () => {
    const csv = await generateCsvFromRows({
      rows: [
        makeRow({ sources: [makeSource({ id: 'source-a', title: 'A' })] }),
        makeRow({
          proposal: makeProposal({ id: 'proposal-2', profileId: 'profile-2' }),
        }),
      ],
      includeReviews: true,
      includeSources: true,
    });

    expect(
      parseRows(csv).map((row) => [
        row['Proposal ID'],
        row['Contributing Proposal: Proposal ID'],
        row.Record,
      ]),
    ).toEqual([
      ['proposal-1', 'source-a', 'Proposal'],
      ['proposal-2', '', 'Proposal'],
    ]);
  });
});

describe('generateProposalsCsv field selection', () => {
  const sourceTemplate: FormJsonSchema = {
    type: 'object',
    properties: {
      title: { type: 'string', title: 'Idea title', 'x-format': 'short-text' },
      impact: {
        type: 'string',
        title: 'Expected impact',
        'x-format': 'long-text',
      },
    },
    'x-field-order': ['title', 'impact'],
  };

  const rowWithSource = makeRow({
    proposal: makeProposal({
      proposalData: { category: [], attachmentIds: [], summary: 'Paint' },
    }),
    sources: [
      {
        proposal: makeProposal({
          id: 'source-a',
          profileId: 'profile-source-a',
          formSchemaId: 'source-template',
          profile: { name: 'A' },
          proposalData: { category: [], attachmentIds: [], impact: 'Shade' },
          formSchema: sourceTemplate,
        }),
        reviews: [],
        hasSubmittedReview: false,
      },
    ],
  });

  const getHeaders = (csv: string): string[] => parseCsv(csv)[0] ?? [];

  it('writes only the selected proposal columns, in file order', async () => {
    const csv = await generateCsvFromRows({
      rows: [rowWithSource],
      proposalFields: ['proposalLink', 'custom:summary', 'budget'],
    });

    expect(getHeaders(csv)).toEqual([
      'Budget',
      'Proposal summary',
      'Proposal Link',
      'Review Links',
    ]);
    expect(parseSingleRow(csv)).toMatchObject({
      'Proposal summary': 'Paint',
      'Proposal Link': getProposalUrl('profile-1'),
    });
  });

  it('writes no proposal column when the selection is empty', async () => {
    const csv = await generateCsvFromRows({
      rows: [makeRow()],
      proposalFields: [],
    });

    expect(getHeaders(csv)).toEqual(['Review Links']);
  });

  it('ignores a key that matches no column of the exported proposals', async () => {
    const csv = await generateCsvFromRows({
      rows: [makeRow()],
      proposalFields: ['custom:missing', 'code', 'Code'],
    });

    expect(getHeaders(csv)).toEqual(['Code', 'Review Links']);
  });

  it('writes every source column when only some proposal columns are selected', async () => {
    const getSourceHeaders = (csv: string) =>
      getHeaders(csv).filter((header) =>
        header.startsWith('Contributing Proposal: '),
      );
    const all = await generateCsvFromRows({
      rows: [rowWithSource],
      includeSources: true,
    });
    const selected = await generateCsvFromRows({
      rows: [rowWithSource],
      includeSources: true,
      proposalFields: ['custom:summary'],
    });

    expect(getSourceHeaders(selected)).toEqual(getSourceHeaders(all));
    expect(getSourceHeaders(selected)).toContain(
      'Contributing Proposal: Expected impact',
    );
    expect(getHeaders(selected)).not.toContain('Budget');
  });

  it('writes the same file when every field of the template is selected as when the selection is absent', async () => {
    const proposalFields = getProposalExportFields(formSchema).map(
      ({ key }) => key,
    );
    const generate = (selection: { proposalFields?: string[] }) =>
      generateCsvFromRows({
        rows: [rowWithSource],
        reviewPhases: [makeReviewPhase({ fieldKeys: ['feasible'] })],
        includePhasesWithoutReviews: true,
        includeReviews: true,
        includeSources: true,
        ...selection,
      });

    const unselected = await generate({});
    expect(await generate({ proposalFields })).toBe(unselected);
    expect(getHeaders(unselected).slice(0, proposalFields.length)).toEqual(
      getProposalExportFields(formSchema).map(({ label }) => label),
    );
  });
});
