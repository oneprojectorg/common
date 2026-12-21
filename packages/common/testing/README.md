# Vitest + Supabase Integration Testing

This directory holds the harness for running integration tests with Vitest against an **isolated test Supabase instance**. It is published as `@op/common/testing` so `packages/common`, `services/api` and `tests/e2e` can all use it. Vitest tests import every helper (the Supabase helpers, the `Test*DataManager` classes and the `data/` fixtures) from that one entry point:

```typescript
import { TestReviewsDataManager, createProposal } from '@op/common/testing';
```

There are three other entries. `@op/common/testing/data` holds only the `data/` fixtures, for Playwright specs in `tests/e2e`: the main entry loads `setup.ts`, which needs a Vitest runtime. `@op/common/testing/vitest` holds the config-time options that `vitest.config.ts` files load, so it does not import the Supabase clients. `@op/common/testing/mocks/deepl` gives tests the `mockTranslateText` spy that `setup.ts` installs for `deepl-node`.

## Naming rule

|                | Unit                  | Integration                  |
| -------------- | --------------------- | ---------------------------- |
| File           | `<name>.unit.test.ts` | `<name>.test.ts`             |
| Infrastructure | none                  | test Supabase on 55321/55322 |
| Vitest project | `unit`                | `integration`                |

The unmarked file is the integration test, so a forgotten `.unit` marker sends a
file to the integration project — slow, but correct. The rule applies to
`packages/common`. `services/api` has one integration project, so every test
there is an integration test.

## Isolated Test Environment

The test setup uses a **separate Supabase instance** running on different ports:

| Service   | Development | Testing   |
| --------- | ----------- | --------- |
| API       | 54321       | **55321** |
| Database  | 54322       | **55322** |

This allows you to:

- ✅ Keep your development Supabase running
- ✅ Run tests in complete isolation
- ✅ Avoid port conflicts
- ✅ Reset test data without affecting development

## Prerequisites

1. **macOS on Apple silicon (14 or later) or Linux with glibc 2.35 or later** - The test
   instance runs as native processes, not in Docker. The first start downloads the
   service binaries to `~/.supabase/cache/stack`.
2. **Supabase CLI** - `pnpm install` installs the pinned version

## Getting Started

### 1. Start Test Supabase Instance

```bash
# Start the isolated test instance
pnpm test:supabase:start

# Check status
pnpm test:supabase:status

# Stop when done (optional)
pnpm test:supabase:stop
```

This starts a completely separate Supabase instance for testing.

### 2. Verify Test Supabase is Running

```bash
pnpm test:check-supabase
```

This script checks if the **test instance** (port 55321) is accessible.

### 3. Run Database Migrations (Optional)

`globalSetup.ts` migrates and seeds on every run, so this is only needed to
inspect the database outside a test run.

```bash
pnpm w:db migrate:test
pnpm w:db seed:test
```

### 4. Run Integration Tests

```bash
# Every package through turbo; the packages that use the test database run one after another
pnpm test

# A single package
pnpm w:api test
pnpm w:common test:unit
pnpm w:common test:integration

# Run with coverage
pnpm w:api test:coverage
```

### 5. Manage Test Supabase Instance

```bash
# Start test instance
pnpm test:supabase:start

# Check status
pnpm test:supabase:status

# Reset the test database, then run `migrate:test` (no seed)
pnpm test:db:reset

# Stop test instance
pnpm test:supabase:stop
```

## Test Configuration

### Environment Variables

The test setup automatically configures these environment variables for the **test instance**:

- `NEXT_PUBLIC_SUPABASE_URL`: `http://127.0.0.1:55321` _(test port)_
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`: Default Supabase demo key
- `DATABASE_URL`: `postgresql://postgres:postgres@127.0.0.1:55322/postgres` _(test port)_
- `NODE_ENV`: `test`

### Test Setup (`setup.ts`)

The setup file:

- Initializes a Supabase test client
- Leaves migrations and seeding to `globalSetup.ts`, which runs once per run
- Mocks environment variables
- Provides global setup/teardown hooks
- Configures test isolation

### Collaboration documents

Integration tests run the real `@op/collab` against the test database.
`globalSetup.ts` starts the real Hocuspocus service (`createCollaborationServer`)
on a free port, and each worker's setup file points `HOCUSPOCUS_INTERNAL_URL` at
it, so a flush before submit, a version or pricing reaches a real server.

- Every proposal that the service or the `createProposal` factory creates has
  an empty `collaboration_documents` row. Write field values into it with
  `writeProposalDocument` (pass `versionKind` to also save a version and point
  the proposal at it, as a submit does).
- A document without a row is on TipTap Cloud. Tests serve TipTap's REST API
  with the fetch fake in `mocks/tiptapCloud.ts`
  (`TestDecisionsDataManager.moveProposalDocumentToTipTap`).

### Test Utilities (`supabase.ts`)

Utility functions for common test operations, re-exported from
`@op/common/testing`:

- `createTestUser()` - Create test users
- `signInTestUser()` - Authenticate test users
- `insertTestData()` - Insert test data

The tRPC callers (`createAuthenticatedCaller`, `createTestContextWithSession`)
stay in `services/api/src/test/supabase-utils.ts`, because they need `appRouter`.
That file also re-exports the helpers above.

## Writing Integration Tests

### Basic Test Structure

```typescript
import { describe, expect, it } from 'vitest';

import { createTestUser } from '@op/common/testing';

describe('My Integration Tests', () => {
  it('should test database operations', async () => {
    // Create test user
    const user = await createTestUser('test@example.com');

    expect(user).toBeDefined();
  });
});
```

### Testing Authentication

```typescript
it('should handle user authentication', async () => {
  const email = `test-${Date.now()}@example.com`;

  // Create and sign in user
  await createTestUser(email);
  const session = await signInTestUser(email);

  expect(session.user).toBeDefined();
  expect(session.session).toBeDefined();
});
```

### Testing Real-time Features

```typescript
it('should handle real-time subscriptions', async () => {
  let received = false;

  const subscription = supabaseTestClient
    .channel('test-changes')
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'my_table',
      },
      () => {
        received = true;
      },
    )
    .subscribe();

  // Trigger change
  await insertTestData('my_table', { name: 'test' });

  // Wait for real-time event
  await new Promise((resolve) => setTimeout(resolve, 1000));

  await supabaseTestClient.removeChannel(subscription);
  expect(received).toBe(true);
});
```

## Property-Based Tests

A property test states a rule that holds for every input. [fast-check](https://fast-check.dev/) generates the inputs and shrinks a failing input to a minimal one.

- Write each property as `fc.assert(fc.property(...))` inside an `it`. Use `fc.asyncProperty` and `await` when the property calls the database.
- Put a property in the test file of the module it covers. It follows the naming rule above.
- Put an arbitrary (generator) that more than one file uses in `testing/arbitraries/`. Inside `@op/common`, import it by relative path; other workspaces import `@op/common/testing/arbitraries`. Production code never imports fast-check.
- Add a property that parses the arbitrary's output with the module's zod schema, so the arbitrary cannot drift from the schema.
- Build valid values directly. Use constrained arbitraries, `.map` and `.chain`; avoid `.filter` and `fc.pre`.
- Draw keys and values from a small pool, so that generated paths, data and repeats collide.
- Check the distribution with `fc.sample` before you trust a property: a property that sees only empty results proves little.
- Prove that each property can fail: break the code on purpose, run the property, then restore the code.

### Model-Based Tests

A model-based test runs random sequences of service calls against the test database. After each call, it compares the result with a small in-memory model. Name the file `<name>.model.test.ts`. `src/services/decision/sms/smsBallot.model.test.ts` is an example:

- Seed the decision once per test. Reset the state that the commands change at the start of each run, in the `asyncModelRun` setup.
- Write one `fc.AsyncCommand` class for each service call. `run` updates the model, calls the service and compares the two.
- Give each rule its own case when one rule can hide another. A budget can make a pick limit unreachable.
- Set `numRuns` on the call. Each run makes many database calls.

A failure prints the shortest command sequence that fails, for example `[add(101),move(101 to -1)]`.

### Generated Database State

`decisionGraphArbitrary` in `testing/arbitraries/decisionGraph.ts` generates a graph of decisions and proposals. It uses `fc.entityGraph`. Each proposal refers to one decision, so every graph is valid. Ask only for the entities that the test needs:

```ts
// Proposals only: each proposal brings or shares a decision.
decisionGraphArbitrary({
  pool: { decision: { maxLength: 0 }, proposal: { minLength: 1 } },
});

// Narrow a field: every decision gets a budget of 700.
decisionGraphArbitrary({
  fields: { decision: { voting: fc.constant({ voterBudget: 700 }) } },
});
```

Names and titles come from `userTextArbitrary`: words in any script, with emoji and single spaces. Do not use fixed names such as `'Proposal 1'` in a property. A fixed name never finds a bug in name storage.

`materializeDecisionGraph({ graph, testData })` writes the graph to the test database through the service layer. It returns each decision's ballot key and the code of each proposal. `src/services/decision/sms/votingDecisionGraph.test.ts` is an example. Each run seeds whole decisions, so set a low `numRuns`.

### Settings

`unitSetup.ts` and `setup.ts` call `configureFastCheck()` from `@op/vitest-config/fast-check`. Two environment variables change the fast-check defaults:

| Variable      | Effect                                                     |
| ------------- | ---------------------------------------------------------- |
| `FC_NUM_RUNS` | Sets the number of runs for a property with no `numRuns`   |
| `FC_SEED`     | Replays the seed that a failure message prints             |

```bash
FC_SEED=<seed> pnpm w:common test:unit -t "<test name>"
```

## Best Practices

### Test Isolation

- Each test should clean up after itself
- Use `beforeEach` hooks to reset state
- Use unique identifiers (timestamps) for test data

### Database Schema

- Tests assume certain tables exist (profiles, posts, etc.)
- Adjust table names and fields based on your actual schema
- Use try/catch blocks for optional schema-dependent tests

### Performance

- Test files run concurrently; `turbo.json` runs the `@op/api` tests after the `@op/common` tests because both use this database
- Use appropriate timeouts for database operations
- Clean up only necessary tables to improve speed

### Error Handling

- Test both success and failure scenarios
- Verify error messages and codes
- Handle cases where tables might not exist

## Troubleshooting

### Supabase Not Running

```
❌ Cannot connect to Supabase. Is it running?

To start Supabase locally:
  Run: pnpm test:supabase:start
```

### Connection Issues

- Check Supabase status: `pnpm test:supabase:status`
- Restart Supabase: `pnpm test:supabase:stop && pnpm test:supabase:start`

### Schema Issues

If tests fail due to missing tables, reset and migrate the test database:
`pnpm test:db:reset`. A bare `supabase db reset` targets
`supabase/supabase-dev.toml`, the development database.

### Port Conflicts

Ports from `supabase/supabase-test.toml`:

- API: 55321
- DB: 55322

Studio and Mailpit are disabled for the test instance. Change ports in that
file if they conflict with other services.

The CLI keys a native stack by project root and git branch. A test stack that
still runs on another branch or worktree holds these ports, and `start` names
its project. Stop it there, or run `pnpm exec supabase stop --all`. A
Docker test instance from an older CLI holds them too: stop it with
`docker stop $(docker ps -q --filter name=common-test)`.

## File Structure

```
packages/common/testing/
├── README.md            # This file
├── index.ts             # `@op/common/testing` entry point
├── constants.ts         # TEST_USER_DEFAULT_PASSWORD
├── globalSetup.ts       # Migrate + seed and start Hocuspocus once per run, verify empty tables after
├── hocuspocus.ts        # Points `flushDocuments` in a worker at that Hocuspocus service
├── setup.ts             # Per-file setup: module mocks, Supabase clients
├── mocks/               # Shared module mocks, see mocks/README.md
├── supabase.ts          # Test user / session / insert helpers
├── data/                # Row-level fixtures: organizations, decisions, reviews
├── helpers/             # Test*DataManager classes with per-test cleanup, see helpers/README.md
├── vitest.ts            # TEST_ENV and defineIntegrationProject({ root })
├── unitSetup.ts         # Unit-project guard against a real database connection
├── check-supabase.ts    # Supabase health check script
└── supabase-test.ts     # Test Supabase instance management script
```

## Configuration Files

- `vitest.ts` - shared vitest options, consumed by each package's `vitest.config.ts`
- `../../../supabase/supabase-test.toml` - test Supabase configuration
- `../package.json` - the harness scripts (`test:supabase:*`, `test:check-supabase`)
