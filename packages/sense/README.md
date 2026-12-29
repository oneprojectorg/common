# @op/sense

The One Project design system: the components the app is built from, and the
rules that keep them coherent.

Sense is [shadcn/ui](https://ui.shadcn.com) in its **Base UI** style — the
components are generated from shadcn's registry, and underneath them sits
[Base UI](https://base-ui.com) rather than the legacy Radix build. Theming comes
from `@op/styles`, so a component looks like One Project without any component
file knowing what "One Project" looks like.

It replaced `@op/ui`, our fork of Intent UI built on React Aria, which was
deleted from the repo in August 2026.

**Storybook is the component reference.** `pnpm w:sense dev` → http://localhost:3600.
Every component has stories, each one has an **A11y** panel running axe against
it live, and the props tables are generated from the source. Start there before
you read anything here.

---

## Why Base UI

Three properties we were missing:

- **Accessible by default.** Focus management, `aria-*` wiring, typeahead,
  roving tabindex, dismiss and scroll-lock behaviour are the library's job. We
  get them right by not implementing them.
- **Unstyled.** Base UI ships behaviour and no appearance, so our tokens are the
  only source of visual truth. There is no vendor theme to fight.
- **Server-component friendly.** `'use client'` sits on the primitives that need
  it, so a page composed of sense components can stay a server component.

The trade against React Aria: Base UI uses native DOM prop names (`disabled`,
`onClick`, `checked`) rather than RAC's (`isDisabled`, `onPress`, `isSelected`).
Less to memorise, and it composes with plain HTML.

## Structure

```
packages/sense/
├── .storybook/                    # Storybook + addon config
└── src/
    ├── components/
    │   ├── ui/                    # PRIMITIVES — generated, regenerable
    │   │   ├── button.tsx
    │   │   ├── button.stories.tsx
    │   │   └── …
    │   └── <Name>/                # COMPOSITES — hand-written
    │       ├── index.tsx
    │       └── index.stories.tsx
    ├── hooks/
    └── lib/utils.ts               # cn()
```

The split is the important part:

**Primitives** (`components/ui/`) come from the shadcn registry. They are
regenerable — `shadcn add <name>` can overwrite one — so they carry no product
knowledge and no OP-specific styling beyond semantic classes. Filenames are
kebab-case because that's what the CLI writes.

**Composites** (`components/<Name>/`) are ours. They compose primitives into
things the product needs (`ProposalCard`, `PhaseStepper`, `FacePile`) and they
are never overwritten by a tool.

Stories live next to the component they document, so a component and its docs
move, rename, and get deleted together.

## Using it

Import per component, via a PascalCase subpath:

```ts
import { Button } from '@op/sense/Button';
import { Dialog, DialogContent, DialogTrigger } from '@op/sense/Dialog';
import { ProposalCard } from '@op/sense/ProposalCard';
import { cn } from '@op/sense/lib/utils';
```

The subpath is decoupled from the on-disk filename, and every public component
has an explicit entry in `package.json#exports`. There is no barrel import —
`import { Button } from '@op/sense'` does not work, by design.

### Always import `cn` from sense

```ts
import { cn } from '@op/sense/lib/utils';
```

This `cn` registers our custom tokens with `tailwind-merge`. Stock `twMerge`
can't tell `text-title` (a size) from `text-primary` (a colour) and silently
drops the size when both appear in one merge; it also reads `font-strong` as a
font family, so `font-normal` never displaces it. Using the wrong `cn` produces
components that look right until someone passes a `className`.

## Styling

All design values live in `@op/styles`, in **two files**. (The package ships two
others: `intent-ui-theme.css`, a leftover of the pre-sense theme that is being
retired, and `tw-animate.css`, which is vendored. Neither is a place to put a
token.)

| File | Holds | Rule |
|---|---|---|
| `tokens.css` | Raw values — the colour ramps, radii, shadows, spacing, breakpoints straight out of Figma | Values only. A token here has no opinion about where it's used. |
| `theme.css` | Semantic names — `--primary`, `--background`, `--muted-foreground`, `--border`… mapped onto those raw values | Meaning only. This is the package entry point. |

The type scale is the one exception: `--text-label` through `--text-display` and
`--font-weight-strong` live in `theme.css`, not `tokens.css`, because their
responsive step-up is defined alongside them.

Components reference **semantic** classes — `bg-primary`, `text-muted-foreground`,
`border-input` — never raw tokens and never literal values. That indirection is
what lets a rebrand be a `theme.css` edit instead of a sweep.

Anything that already imports `@op/styles` gets sense theming for free. There is
no per-component CSS and no wrapper class to remember: the tokens live on
`:root`.

### Type scale

Four serif heading steps, plus one weight:

| Class | < 768px | ≥ 768px |
|---|---|---|
| `text-label` | 16px | 16px |
| `text-title` | 18px | 20px |
| `text-headline` | 20px | 30px |
| `text-display` | 24px | 48px |

`font-strong` is weight 450 — a real face in the variable font, between `normal`
and `medium`.

These are **serif headings**. Sans control labels (buttons, inputs, table
headers) use the generic Tailwind scale (`text-sm`, `text-base`) with default
tracking. Reaching for `text-label` on a button label is the common mistake.

Note the steps switch at `md` (768px), not `sm` (640px).

## Accessibility

Treated as a correctness property, not a polish pass.

**What you get for free.** Base UI owns focus trapping and restoration, roving
tabindex, typeahead, `aria-expanded`/`aria-controls`/`aria-selected` wiring,
dismiss behaviour, and scroll locking. Don't reimplement any of it, and don't
work around it — if a component fights you, the composition is usually wrong.

**What you still owe.** Four things the library cannot infer:

1. **An accessible name on every icon-only control.** `<Button size="icon-sm">`
   with only an icon inside is a nameless button. Pass `aria-label`.
2. **A real label on every input.** `Field` + `FieldLabel`, or `htmlFor`
   pointing at the control's `id`, where the design shows a label;
   `aria-label` where the field stands in for its content (`EditableText`, a
   search box). A placeholder is not a label.
3. **Announcements for content that changes without a navigation.** Async
   results, counts, validation errors, save states — `aria-live="polite"`.
4. **Semantics for anything clickable that isn't a button or link.** A clickable
   card or row needs a real control inside it, not a click handler on a `div`.

**Colour and motion.** Use semantic tokens and contrast comes with them; a
hand-picked colour is where contrast failures enter. Anything that moves needs
a `motion-reduce:` branch; colour, opacity and shadow fades do not.

**RTL.** Use logical properties everywhere — `ms-`/`me-`, `ps-`/`pe-`,
`start-`/`end-`, `text-start`/`text-end` — never `ml-`/`pl-`/`left-`. Directional
icons flip with `rtl:-scale-x-100`. The app ships Arabic; RTL is not
hypothetical.

**How it's checked.** Two layers, at different stages of maturity:

- **Component level** — the **A11y** panel in Storybook runs axe against the
  story you're looking at, live, as you build. Read it before you open a PR.
  Not yet enforced in CI: the headless gate (`@storybook/addon-vitest`) is
  blocked on an upstream Vite/ESM break between `@testing-library/dom` and
  `aria-query@5.3.0`, where `import { elementRoles }` resolves to nothing. It
  lands in its own PR once that clears.
- **Route level** — `pnpm a11y:baseline` runs axe over every committed route
  against `tests/e2e/a11y-baseline/known-violations.json`, and **is** enforced.
  See `tests/e2e/a11y-baseline/README.md`.

The route baseline is a punch-list, not an allow-list: an entry is debt to drive
to zero, and CI fails on a violation that isn't listed **and** on a listed one
that no longer fires. The component gate will work the same way, with a
per-story `parameters.a11y.test` opt-out standing in for the JSON list.

## Storybook

```bash
pnpm w:sense dev      # http://localhost:3600
pnpm w:sense build    # static build
```

On a fresh clone, run `pnpm build` once first. `@op/styles` resolves to a
generated `dist/styles.css`, and these scripts call Storybook directly rather
than through turbo, so without it you get
`Failed to resolve entry for package "@op/styles"`. CI builds via
`turbo build --filter=@op/sense`, which compiles the dependency first.

Every story has to compile and bundle, so the build is the current CI check.
Stories are meant to become the test suite too — rendered headless with axe on
each — which is what the blocked `@storybook/addon-vitest` gate above will add.

## Adding a component

Both recipes are written out for agents in [`CLAUDE.md`](./CLAUDE.md); the short
version:

**A primitive** — run `shadcn add <component>` from this package (the app has no
shadcn config, by design, so primitives can't land outside the design system),
add a `package.json#exports` entry, write a story. Never edit a primitive to use
OP tokens directly; if it looks wrong, the fix is in `theme.css`.

**A composite** — hand-write `src/components/<Name>/index.tsx` composing
primitives via relative imports, add the exports entry, write a story.

Forgetting the exports entry gives consumers a clear
`Cannot find module '@op/sense/<Name>'` — that's the drift signal.

## Known upstream patches

These primitives differ from unmodified registry output because shadcn's
published source lags its declared dependency versions. Reapply if you re-run
`shadcn add` for them:

- `calendar.tsx` — removed the `table:` `className` entry. `react-day-picker`
  v10 dropped `table` from its `ClassNames` type; the registry still emits it.
- `calendar.tsx` — the days inside a range and the connectors behind its
  start and end use `bg-accent` (a light primary tint) in place of `bg-muted`.
  Our `--muted` is close to white, so a selected range barely showed.
- `calendar.tsx` — `dir` defaults to the nearest `DirectionProvider`, so the
  arrow keys and the month chevrons flip on RTL pages without each caller
  passing it.
- `calendar.tsx` — `locale` and `numerals` default to the nearest
  `CalendarLocaleProvider`, so month and weekday names follow the page
  without each caller passing them. Without a provider it needs a `locale`
  prop, or it throws in development.
- `calendar.tsx` — the month dropdown falls back to `en-US`, not the browser
  language, when no locale is set, so it matches the English grid.
- `calendar.tsx` — the day button focuses with `preventScroll`. It focuses
  before the popover is positioned, when the popup still sits at the top of
  the page, so a plain `focus()` scrolled the page to the top on open.
- `dialog.tsx`, `alert-dialog.tsx` — the backdrop is rendered with `forceRender`.
  Base UI skips the backdrop of a nested dialog by default, which left the
  parent dialog undimmed behind the child.
- `radio-group.tsx` — `RadioGroupItem` renders its `children` before the
  checked mark. The registry drops them, so an item could not show its value,
  such as the dot of a color swatch.
- `popover.tsx` — the positioner takes `dir` from the nearest
  `DirectionProvider`. Floating UI decides which side `align="start"` means
  from the popup's CSS direction, and the portal moves the popup under
  `<body>`, so without it a popover in an RTL region aligned to the left.
- `tabs.tsx` — `Tabs` forwards `orientation` to `TabsPrimitive.Root` as well
  as setting `data-orientation`. The registry only sets the attribute, so the
  styling went vertical while Base UI stayed horizontal: arrow keys stayed
  left/right and the list had no `aria-orientation`.
- `tabs.tsx` — `TabsList` has a `sidebar` variant (sidebar palette, tinted
  active tab, no card) for a settings-style nav column. Not in the registry.
- `sidebar.tsx` — `Sidebar` takes a `borderless` prop that drops the `sidebar`
  variant's edge border. Not in the registry.
- `sidebar.tsx` — the ⌘B / Ctrl+B toggle skips a keydown whose default is
  already prevented, so a rich-text editor's Bold shortcut no longer also opens
  or closes the sidebar.
- `field.tsx` — `FieldContent` drops its `gap-1.5` (and the description's
  `nth-last-2` pull-up) when its `Field` holds a switch, radio or checkbox, so the
  helper text sits right under the label, as on the account settings
  two-step switch. Not in the registry.
- `scroll-area.tsx` — dropped an unused `import * as React from "react"` that
  fails `noUnusedLocals`.
- `sheet.tsx` — moved the panel width out of the `data-[side=left|right]:`
  variants into a plain `side === 'left' || side === 'right'` branch
  (`w-7/8 sm:max-w-sm`). As a variant it outranked a caller's own `w-*` /
  `max-w-*` on specificity, and `cn` cannot merge across different variant
  chains, so `className` was silently ignored (the mobile `Sidebar`'s
  `w-(--sidebar-width)` lost to `data-[side=left]:w-7/8`). The `data-[side]`
  variants for insets, borders and translates are stock — keep them.
- `input.tsx`, `textarea.tsx` — added `unstyled`: drops the chrome (border,
  fill, padding, radius, height, type size, the focus and invalid rings; the
  resize grip on `textarea`) and keeps the behaviour, for a field that reads as
  the text around it (`EditableText`, the process overview). The counterpart of
  `Button`'s `bare`. It also stamps `data-unstyled`, so the read-only tint in
  `@op/styles/theme.css` skips the field.
- `textarea.tsx` — the `ref` goes through `lib/useFieldSizingFallback`, which
  sizes the box from `scrollHeight` where `field-sizing: content` is
  unsupported (Firefox) and only merges the ref elsewhere.
- `sheet.tsx` — added `inline-start` / `inline-end` to `side`, resolved against
  `useDirection` before the physical variants are applied. Base UI already
  reports those two as `data-side` values on its positioned surfaces; `Sheet`
  is the one that did not accept them, which left every RTL caller writing
  `side={isRtl ? 'left' : 'right'}`.
- `sidebar.tsx` — `SidebarGroupLabel` is `text-sm text-muted-foreground`
  instead of the registry's `text-xs text-sidebar-foreground`. We don't use a
  12px size, and every sidebar was overriding both at the call site.
- `badge.tsx` — added a `size` axis (`default` / `md` / `lg`) with the height,
  text size and icon size per step, and sized `BadgeNumber`'s min width to
  match. `Tag` and the app pass `size`, so dropping it breaks their builds.
  `variant` and `size` are typed non-nullable, since cva emits no classes for
  `null`. `size` stays out of the `useRender` state: a `data-size` on a badge
  would match the avatar group's `has-data-[size]` selectors.
- `checkbox.tsx` — an `indeterminate` checkbox is filled like a checked one
  and shows a dash. The registry styles only `data-checked`, so a mixed
  checkbox showed a check on an empty box.
- `table.tsx` — `Table` takes `containerClassName` for its scrolling
  container. The container's `overflow-x-auto` makes it the scroll parent of a
  `sticky` header, so the rows must scroll in it, not in an ancestor.
- every primitive that moves — `motion-reduce:transition-none` next to each
  transform, size or position transition and each `transition-all`; every
  popup carries `motion-reduce:data-open:animate-none
  motion-reduce:data-closed:animate-none`. See the motion note in `CLAUDE.md`.
