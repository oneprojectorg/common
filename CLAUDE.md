# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) and other AI agents when working with code in this repository.

## Development Commands

- **Type checking**: `pnpm typecheck` (all workspaces via Turbo) or `pnpm w:app typecheck` (main app only) — run after making changes
- **Format checking**: `pnpm format:check` (required by CI); `pnpm format:changes` formats only files changed in git
- **Test naming**: `<name>.unit.test.ts` is a unit test; `<name>.test.ts` is an integration test against the test Supabase on 55321/55322. Applies to `packages/common`; every `services/api` test is an integration test
- **Tests**: `pnpm test` runs every package through turbo; the packages that use the test database run one after another. `pnpm w:common test:unit` / `pnpm w:common test:integration` run one project. Run `pnpm test:supabase:start` first
- **Workspaces**: use the `pnpm w:<name>` shortcuts defined in the root `package.json` scripts (e.g. `pnpm w:app`, `pnpm w:db`)
- **Dependencies**: add with `pnpm add <package> --filter <workspace-name>`; a version that two or more workspaces use goes in the `catalog:` block of `pnpm-workspace.yaml`, and each workspace refers to it with `catalog:`; `pnpm deps:unused` reports unused dependencies and deletes nothing

## Architecture Overview

Monorepo with `apps/`, `packages/`, and `services/` — directory names are self-describing; the non-obvious ones:

- **`apps/app`**: main Next.js frontend (App Router, React 19, Tailwind, Zustand)
- **`apps/api`**: Next.js server that hosts the tRPC API; the routers, procedures, and middleware live in `services/api` (`@op/api`)
- **`@op/common`** (`packages/common`): shared business logic and service layer
- **`@op/db`** (`services/db`): Drizzle ORM schema, migrations, and database client

Architecture decisions are recorded as ADRs — the numbered files matching `docs/adr/[0-9]*.md`. Read them before you propose a structural change. Say so when one contradicts your task; do not work around it. An absent ADR does not mean the area is unconstrained: the set is still filling up, and the rules in this file stay binding. [`docs/adr/README.md`](docs/adr/README.md) defines when to write one and in what format. Follow it, not an ADR convention from a skill.

## Key Technical Details

### UI Component System

`@op/sense` (`packages/sense`) is the design system — shadcn/ui in its Base UI style, themed by `@op/styles`.

- **Read [`packages/sense/CLAUDE.md`](packages/sense/CLAUDE.md) before building UI.** It covers the accessibility obligations, how to add a primitive or composite, and the Base UI behaviours that bite.
- **Always prefer an existing `@op/sense` component over a vanilla html element** such as `<button>` or `<h2>`. Browse them with `pnpm w:sense dev` (Storybook, http://localhost:3600).
- **Import per component** — `import { Button } from '@op/sense/Button'` — and get `cn` from `@op/sense/lib/utils` (ours registers the custom type tokens with `tailwind-merge`; stock `twMerge` drops them).
- **Always use design tokens** — never arbitrary Tailwind values (e.g. `text-[14px]`, `bg-[#333]`):
  - Colors: semantic classes (e.g. `bg-primary`, `text-muted-foreground`, `border-input`) — raw values in `packages/styles/tokens.css`, semantic names in `packages/styles/theme.css`
  - Text sizes: the sense type scale (`text-label`, `text-title`, `text-headline`, `text-display`) — no raw Tailwind size utilities we haven't defined, and never the legacy `text-title-*` scale
- **Always use logical properties** — `ms-`/`me-`, `ps-`/`pe-`, `start-`/`end-`, `text-start`/`text-end` — never `ml-`/`pl-`/`left-`. The app ships Arabic.
- **Isolate user-authored text** — a title, name, or category can run counter to the page direction, and without isolation its punctuation lands on the wrong side. Wrap it in `<bdi>`; if the block truncates or clamps, it needs `dir="auto"` plus `ltr:text-left rtl:text-right` instead, or the ellipsis clips the wrong end. See [`packages/sense/CLAUDE.md`](packages/sense/CLAUDE.md) for the reasoning and which sense components already do this.
- Tailwind configuration is centralized in `@op/styles`: `tokens.css` holds raw values, `theme.css` holds semantics and is the package entry

### Accessibility

Treat accessibility as a correctness property, not a polish pass. Base UI gives us focus management, keyboard navigation and `aria-*` wiring for free — don't reimplement or work around it. Four things it can't infer, which are on you:

1. **An accessible name on every icon-only control** (`aria-label` on `<Button size="icon-*">`) — the most common defect in this codebase
2. **A real label on every input** — `Field` + `FieldLabel` or `htmlFor` where the design shows a label; `aria-label` where the field stands in for its content (an inline-edited title, a search box). A placeholder is not a label
3. **`aria-live="polite"` on content that changes without a navigation** — async results, counts, validation errors, save states
4. **Real controls for anything clickable** — never `onClick` on a `div`

Two harnesses check it, both punch-lists rather than allow-lists (CI fails on an unlisted violation *and* on a listed one that no longer fires):

- **Components**: the **A11y** panel in Storybook (`pnpm w:sense dev`) runs axe against the story you are looking at. Not yet CI-enforced — the headless gate is blocked upstream; see `packages/sense/README.md`
- **Routes**: `pnpm a11y:baseline` runs axe over every committed route — see `tests/e2e/a11y-baseline/README.md`

### Database & tRPC

- After schema changes: run `pnpm w:db generate` to generate migrations
- **Drizzle relations**: define new relations in `services/db/relations.ts` using the v2 `defineRelations` API (the source of truth for `db.query`). The v1 `relations()` blocks in individual `*.sql.ts` files still exist for legacy `db._query` callers but should **not** be added for new tables.
- **Row types**: derive a table's row type with `typeof <table>.$inferSelect` (e.g. `export type Foo = typeof foos.$inferSelect;`). Prefer this over `InferModel<typeof <table>>`.

## AI Assistant Guidelines

### File Search Scope

- **NEVER search outside the current worktree. Do not exit the current working directory.**
- The working directory is the root of the monorepo; do not traverse to parent directories or other projects

### Coding Conventions

- Never use `any` to fix type errors; avoid type assertions (`as` keyword)
- Always prefer suspense queries over a query with useEffect
- When using Suspense Queries, always add proper error boundaries
- **Component file structure**: Types and interfaces at the top, then the main exported component, then private sub-components and helper functions below. The primary export should be easy to find near the top of the file — don't bury it under utilities.
- **Never sort result sets in JavaScript when the database can `ORDER BY`.** Sorting in JS after a paginated fetch only orders the current page, so pagination silently breaks. If sort order depends on an aggregate (e.g. vote count), do the aggregate + `ORDER BY` in SQL — usually via a `LEFT JOIN` with `GROUP BY` — and have the caller follow the DB's order. JS-side sorts are only acceptable for fully in-memory, never-paginated data.

### Internationalization (i18n)

- **Translation files location**: `apps/app/src/lib/i18n/dictionaries/` — every `.json` file there is a supported language; keep them all in sync
- **ALWAYS** wrap user-facing strings with `t('...')` — never hardcode user-facing text
- **A feature string lives in that feature's namespace under a camelCase ID that names its role, not its wording** ([ADR 0005](docs/adr/0005-key-feature-messages-by-id-inside-namespaces.md)): `const t = useTranslations('onboarding')` then `t('fullName')`, with the English copy as the value in `en.json`. A string belongs to the feature that owns the concept even when another screen reads it
- **A shared label keeps its English text as the key at the top level** — `Cancel`, `Back`, `Email`, `No results` — but only if it is at most four words and holds no `{`, `<` or `.`. Anything longer is a sentence a feature owns
- **No key contains a period**, at any depth — next-intl reads one as a path separator
- **Client components**: `const t = useTranslations('ns')`. **Server components**: `const t = await getTranslations({ locale, namespace: 'ns' })`, or `getTranslations('ns')` in a request-scoped call. Import both from `@/lib/i18n`, which types them from `en.json`
- **For dynamic values**, use interpolation: `t('greeting', { name: userName })` and `t.rich()` for strings that are broken up with styles/components. next-intl types the values each key needs, so a missing or misspelt one is a compile error
- **Check the dictionaries**: key parity, the naming rules and message formatting are unit tests in `apps/app/src/lib/i18n/dictionaries.test.ts` (`pnpm w:app test`). `pnpm i18n:check [<ref>]` diffs against `origin/dev` (CI: the PR's base branch): a key whose English value changed must change in every other locale, so a copy edit can't leave the seven translations stale.

### Logging

- **Never log through `console.*`.** All logging must go through our loggers so it always reports to PostHog:
  - **Server** (services, `@op/common`, tRPC procedures, workflows): `import { logger } from '@op/logging'` — emits OpenTelemetry logs that ship to PostHog. Inside a tRPC procedure prefer `ctx.logger` (adds request context).
  - **Client / browser** (`apps/app`, `'use client'` code): `import { logger } from '@op/logging/client'` — ships a structured record to PostHog Logs (service `common-web`, each data key an attribute) and, for `error`/`warn`, an exception to Error Tracking. It writes to the console outside production only; in production the project's console autocapture would duplicate the record.
- Use `logger.error(message, { error })` for caught errors (pass the caught error under the `error` key), and `logger.warn` / `logger.info` for everything else.
- **Never log a raw client IP**, or anything else that identifies a person directly (email, token, request body) — records land in PostHog and an IP is personal data. See "What not to log" in `packages/logging/README.md`.

### Product analytics (PostHog events)

- **Every new feature or user interaction ships with PostHog events in the same PR.** We cannot measure a feature that sends no events. A refactor or a bug fix that keeps the behavior adds none.
- **Capture an action on the server when the server sees it** (a mutation that succeeds): add a `track*` function to `packages/analytics/src/utils.ts`, wrap it in `services/api/src/utils/analytics.ts` so it takes `ctx`, and call it from the procedure after the write succeeds, inside `waitUntil(...)` (see `services/api/src/routers/decision/proposals/submit.ts`). A new `track*` function and its wrapper take one named-params object with typed properties. The client batches events; a background job calls `flushAnalytics()` before it returns (see `services/workflows/src/functions/modules/decisions/processTransitions.ts`).
- **Capture on the client only what the server does not see** (a dialog opened or dismissed, a tab viewed): `usePostHog()` from `posthog-js/react` in a component or hook, or a small `track*` helper next to the feature (e.g. `rubricAnalytics.ts`).
- **Search for an existing event before you add one.** Name a new event in snake_case, the object then the past-tense action (`proposal_submitted`, `rubric_save_confirmed`); some older events do not follow this rule, so do not copy their form.
- **Properties are snake_case keys with IDs and counts.** Decision events take `getDecisionCommonProperties` from `@op/analytics/client-utils`. Never send an email, a name, an IP or user-written text.
- **Tell product analytics about new events.** List each new event and its properties under a `PostHog events` heading in the PR description. Add the GitHub label `analytics` to the PR (`gh pr edit --add-label analytics`). When the work has an Asana task, also add the Asana tag `analytics` to the task and add Iza Romanowska (Asana user gid `1204654018705149`) to it as a collaborator. Product analytics uses these to find the events and add them to the PostHog dashboards.

## Workflow Notes

- If you need to check interactions in the browser, you can use the Playwright MCP server and open http://localhost:3100 to open the dev server
- **Storybook**: `pnpm w:sense dev` serves the `@op/sense` design system on http://localhost:3600.
- **Never start or kill the dev server on :3100** — it is shared with other agents and managed externally; verify changes statically or in the browser against the already-running server
- Authorization checks are achieved by our access-zones library. We usually get the profileUser and pass the user's roles to `assertAccess`
