/**
 * Process schemas used by pipeline / transition tests.
 */
import type { DecisionSchemaDefinition } from '../../src/services/decision/schemas/types';
import { rankedChoiceBudgetPipeline } from '../../src/services/decision/selectionPipeline/pipelines/rankedChoiceBudgetPipeline';

/**
 * Two phases; the first advances on its end date, so publishing schedules a transition.
 */
export const dateAdvancementSchema = {
  id: 'date-advancement',
  version: '1.0.0',
  name: 'Date Advancement',
  phases: [
    {
      id: 'initial',
      name: 'Initial Phase',
      rules: {
        proposals: { submit: true },
        advancement: { method: 'date', needsApproval: false },
      },
      selectionPipeline: { version: '1.0.0', blocks: [] },
    },
    {
      id: 'final',
      name: 'Final Phase',
      rules: { advancement: { method: 'manual' } },
    },
  ],
} satisfies DecisionSchemaDefinition;

/**
 * Process schema with a limit(2) selectionPipeline on the departing 'submission' phase.
 * Used to test that transitions persist only selected proposals.
 */
export const schemaWithPipeline = {
  id: 'pipeline-schema',
  version: '1.0.0',
  name: 'Pipeline Process',
  proposalTemplate: { type: 'object' },
  phases: [
    {
      id: 'submission',
      name: 'Submission',
      rules: { advancement: { method: 'manual', needsApproval: false } },
      selectionPipeline: {
        version: '1.0.0',
        blocks: [{ id: 'limit-block', type: 'limit', count: 2 }],
      },
    },
    { id: 'review', name: 'Review', rules: {} },
  ],
} satisfies DecisionSchemaDefinition;

/**
 * Three-phase schema with a limiting selectionPipeline on each of the first two phases.
 * submission → review (limit 3), review → final (limit 2).
 * Used to test multi-transition chaining: proposals must survive both pipelines.
 */
export const schemaWithThreePhasesAndPipelines = {
  id: 'three-phase-pipeline-schema',
  version: '1.0.0',
  name: 'Three Phase Pipeline Process',
  proposalTemplate: { type: 'object' },
  phases: [
    {
      id: 'submission',
      name: 'Submission',
      rules: { advancement: { method: 'manual', needsApproval: false } },
      selectionPipeline: {
        version: '1.0.0',
        blocks: [{ id: 'limit-1', type: 'limit', count: 3 }],
      },
    },
    {
      id: 'review',
      name: 'Review',
      rules: { advancement: { method: 'manual', needsApproval: false } },
      selectionPipeline: {
        version: '1.0.0',
        blocks: [{ id: 'limit-2', type: 'limit', count: 2 }],
      },
    },
    { id: 'final', name: 'Final', rules: {} },
  ],
} satisfies DecisionSchemaDefinition;

/**
 * Same shape as schemaWithPipeline but with an explicit pass-all selectionPipeline
 * (empty blocks) on the submission phase. Use this when a test wants every
 * proposal to survive the transition. Named "withoutPipeline" historically because
 * it predates the pass-none default; the explicit empty pipeline now expresses the
 * same intent.
 */
export const schemaWithoutPipeline = {
  ...schemaWithPipeline,
  phases: [
    {
      id: 'submission',
      name: 'Submission',
      rules: { advancement: { method: 'manual', needsApproval: false } },
      selectionPipeline: { version: '1.0.0', blocks: [] },
    },
    { id: 'review', name: 'Review', rules: {} },
  ],
} satisfies DecisionSchemaDefinition;

/**
 * Schema with no selectionPipeline at all. Use this to exercise the pass-none
 * default fallback in advancePhase — proposals are NOT carried into the next phase
 * and the admin is expected to manually pick the survivors.
 */
export const schemaMissingPipeline = {
  ...schemaWithPipeline,
  phases: [
    { id: 'submission', name: 'Submission', rules: {} },
    { id: 'review', name: 'Review', rules: {} },
  ],
} satisfies DecisionSchemaDefinition;

/**
 * Three-phase schema without any selectionPipeline. Lets a middle phase have
 * both inbound and outbound transitions so tests can exercise drafts created
 * strictly inside a bounded phase window.
 */
export const schemaWithThreePhases = {
  ...schemaWithPipeline,
  phases: [
    { id: 'submission', name: 'Submission', rules: {} },
    { id: 'review', name: 'Review', rules: {} },
    { id: 'final', name: 'Final', rules: {} },
  ],
} satisfies DecisionSchemaDefinition;

/**
 * Four phases that all advance by date, each with a pass-all selectionPipeline
 * so proposals flow forward. Used by transition-monitor and phase-write tests.
 */
export const fourPhaseDateSchema = {
  id: 'four-phase-date',
  version: '1.0.0',
  name: 'Monitor Test Schema',
  description: 'Date-based pass-all schema used for transition monitor tests.',
  phases: [
    {
      id: 'submission',
      name: 'Submission',
      rules: {
        proposals: { submit: true },
        advancement: { method: 'date', needsApproval: false },
      },
      selectionPipeline: { version: '1.0.0', blocks: [] },
    },
    {
      id: 'review',
      name: 'Review',
      rules: {
        advancement: { method: 'date', needsApproval: false },
      },
      selectionPipeline: { version: '1.0.0', blocks: [] },
    },
    {
      id: 'voting',
      name: 'Voting',
      rules: {
        voting: { submit: true },
        advancement: { method: 'date', needsApproval: false },
      },
      selectionPipeline: { version: '1.0.0', blocks: [] },
    },
    {
      id: 'results',
      name: 'Results',
      rules: {
        advancement: { method: 'date' },
      },
    },
  ],
} satisfies DecisionSchemaDefinition;

export const schemaWithRankedBudgetPipeline = {
  id: 'ranked-budget-pipeline-schema',
  version: '1.0.0',
  name: 'Ranked Budget Pipeline Process',
  proposalTemplate: {
    type: 'object',
    properties: {
      title: { type: 'string', 'x-format': 'short-text' },
      budget: {
        type: 'object',
        'x-format': 'money',
        properties: {
          amount: { type: 'number' },
          currency: { type: 'string', default: 'USD' },
        },
      },
    },
  },
  phases: [
    {
      id: 'submission',
      name: 'Submission',
      rules: {
        proposals: { submit: true },
        voting: { submit: false },
        advancement: { method: 'manual', needsApproval: false },
      },
      selectionPipeline: { version: '1.0.0', blocks: [] },
    },
    {
      id: 'voting',
      name: 'Voting',
      rules: {
        proposals: { submit: false },
        voting: { submit: true, ranked: true },
        advancement: { method: 'manual', needsApproval: false },
      },
      settings: {
        type: 'object' as const,
        properties: { budget: { type: 'number' as const, minimum: 0 } },
      },
      selectionPipeline: rankedChoiceBudgetPipeline,
    },
    {
      id: 'results',
      name: 'Results',
      rules: { proposals: { submit: false }, voting: { submit: false } },
    },
  ],
} satisfies DecisionSchemaDefinition;
