// @vitest-environment jsdom
import {
  dynamicImportsSettled,
  holdDynamicImports,
} from '@/testing/nextDynamic';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import type { ComponentProps } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import en from '../../../lib/i18n/dictionaries/en.json';
import { ProcessAdminPhaseTimeline } from './ProcessAdminPhaseTimeline';

vi.mock('next/dynamic', () => import('@/testing/nextDynamic'));
beforeAll(dynamicImportsSettled);

// The i18n Link prefetches through the app router, which a unit test has none of.
vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useRouter: () => ({ prefetch: () => {}, push: () => {}, refresh: () => {} }),
  usePathname: () => '/',
}));
vi.mock('@/hooks/useForesight', () => ({
  useForesight: () => ({ elementRef: { current: null } }),
}));

vi.mock('posthog-js/react', () => ({
  usePostHog: () => ({ capture: () => {} }),
}));
vi.mock('@op/sense/Toast', () => ({
  toast: { success: () => {}, error: () => {} },
}));

const transition = vi.hoisted(() => ({ mutate: vi.fn() }));

// The form each phase resolves to on the server, by phase key.
const forms = vi.hoisted(() => ({
  byPhaseId: {} as Record<string, object>,
  requested: [] as string[],
}));
vi.mock('@op/api/client', () => ({
  trpc: {
    useSuspenseQueries: (build: (t: FormQueries) => { phaseId: string }[]) => [
      build({ decision: { getPhaseFormSchemas: (input) => input } }).map(
        ({ phaseId }) => {
          forms.requested.push(phaseId);
          const schema = forms.byPhaseId[phaseId];
          return { formSchemas: schema ? [{ schema }] : [] };
        },
      ),
    ],
    useUtils: () => ({
      decision: { getDecisionBySlug: { invalidate: vi.fn() } },
    }),
    decision: {
      reorderPhases: { useMutation: () => ({ mutate: vi.fn() }) },
      transitionFromPhase: {
        useMutation: () => ({ mutate: transition.mutate, isPending: false }),
      },
      updateDecisionInstance: { useMutation: () => ({ mutate: vi.fn() }) },
    },
  },
}));

type FormQueries = {
  decision: {
    getPhaseFormSchemas: (input: { phaseId: string }) => { phaseId: string };
  };
};

const SLUG = 'community-fund';

const submit = {
  id: 'row-submit',
  slug: 'a1b2c3d4',
  phaseId: 'submit',
  name: 'Submit',
  startDate: '2026-01-01T00:00:00.000Z',
  endDate: '2026-01-31T00:00:00.000Z',
  rules: { proposals: { submit: true } },
};
const review = {
  id: 'row-review',
  slug: 'c9d0e1f2',
  phaseId: 'review',
  name: 'Review',
  startDate: '2026-02-01T00:00:00.000Z',
  endDate: '2026-02-14T00:00:00.000Z',
  rules: { reviews: { submit: true } },
};
const vote = {
  id: 'row-vote',
  slug: 'e5f6a7b8',
  phaseId: 'vote',
  name: 'Vote',
  startDate: '2026-02-01T00:00:00.000Z',
  endDate: '2026-02-28T00:00:00.000Z',
  rules: { voting: { submit: true } },
};

const editorHref = (phaseSlug: string) =>
  `/en/decisions/${SLUG}/phase/${phaseSlug}`;

const validForm = {
  type: 'object',
  required: ['title'],
  properties: {
    title: { type: 'string', title: 'Title', 'x-format': 'short-text' },
    summary: { type: 'string', title: 'Summary', 'x-format': 'long-text' },
  },
};

const renderTimeline = ({
  formsByPhaseId = { submit: validForm },
  ...props
}: Partial<ComponentProps<typeof ProcessAdminPhaseTimeline>> & {
  formsByPhaseId?: Record<string, object>;
}) => {
  forms.byPhaseId = formsByPhaseId;
  forms.requested = [];
  return render(
    <NextIntlClientProvider locale="en" messages={en}>
      <ProcessAdminPhaseTimeline
        slug={SLUG}
        phases={[submit, vote]}
        processInstanceId="instance-1"
        currentStateId={null}
        hasStarted
        canManage
        {...props}
      />
    </NextIntlClientProvider>,
  );
};

afterEach(() => {
  cleanup();
  transition.mutate.mockClear();
});

describe('ProcessAdminPhaseTimeline', () => {
  it('lists every phase in stored order', () => {
    renderTimeline({ currentStateId: 'vote' });

    expect(
      screen.getAllByRole('listitem').map((item) => item.textContent),
    ).toEqual([
      expect.stringContaining('Submit'),
      expect.stringContaining('Vote'),
    ]);
  });

  it('links only the current phase, matched on its text key', () => {
    renderTimeline({ currentStateId: 'vote' });

    expect(screen.getAllByRole('link')).toHaveLength(1);
    expect(
      screen.getByRole('link', { name: /Vote/ }).getAttribute('href'),
    ).toBe(`/decisions/${SLUG}/current`);
  });

  it('tags the current phase as open when it takes proposals', () => {
    renderTimeline({ currentStateId: 'submit' });

    expect(screen.getByText('Now open!')).toBeTruthy();
  });

  it('leaves the tag off a current phase that takes no proposals', () => {
    renderTimeline({ currentStateId: 'vote' });

    expect(screen.queryByText('Now open!')).toBeNull();
  });

  it('shows no current phase before the process starts', () => {
    renderTimeline({ currentStateId: 'submit', hasStarted: false });

    expect(screen.queryByRole('link')).toBeNull();
    expect(screen.queryByText('Now open!')).toBeNull();
  });

  it('shows no current phase when the current key matches none', () => {
    renderTimeline({ currentStateId: 'results' });

    expect(screen.queryByRole('link')).toBeNull();
  });

  it('links every phase to its editor while editing', () => {
    renderTimeline({ currentStateId: 'vote', isEditing: true });

    const links = screen.getAllByRole('link');
    expect(links).toHaveLength(2);
    expect(links.map((link) => link.getAttribute('href'))).toEqual([
      editorHref('a1b2c3d4'),
      editorHref('e5f6a7b8'),
    ]);
  });

  it('links every phase to its editor on a draft that has not started', () => {
    renderTimeline({
      currentStateId: 'submit',
      hasStarted: false,
      isEditing: true,
    });

    expect(
      screen.getAllByRole('link').map((link) => link.getAttribute('href')),
    ).toEqual([editorHref('a1b2c3d4'), editorHref('e5f6a7b8')]);
  });

  it('links the current phase to its editor instead of the current page while editing', () => {
    renderTimeline({ currentStateId: 'vote', isEditing: true });

    expect(
      screen.getByRole('link', { name: /Vote/ }).getAttribute('href'),
    ).toBe(editorHref('e5f6a7b8'));
  });

  it('names each editor link from the phase it shows', () => {
    renderTimeline({ currentStateId: 'vote', isEditing: true });

    expect(screen.getByRole('link', { name: /^Submit.+ - .+$/ })).toBeTruthy();
    expect(screen.getByRole('link', { name: /^Vote.+$/ })).toBeTruthy();
  });

  it('asks for setup on a phase without both dates, at rest too', () => {
    renderTimeline({
      currentStateId: 'submit',
      phases: [submit, { ...vote, endDate: undefined }],
    });

    expect(
      screen.getByRole('link', { name: 'Set up Vote' }).getAttribute('href'),
    ).toBe(editorHref('e5f6a7b8'));
    // The date it has, not a description of the phase.
    const card = screen
      .getByRole('link', { name: 'Set up Vote' })
      .closest('[data-slot="phase-card-setup"]')?.textContent;
    expect(card).toMatch(/\d/);
    expect(card).not.toContain('No dates yet');
  });

  it('asks for setup on a collecting phase with no form', () => {
    renderTimeline({ formsByPhaseId: {} });

    expect(screen.getByRole('link', { name: 'Set up Submit' })).toBeTruthy();
  });

  it('counts a collecting phase with a title-only form as set up', () => {
    renderTimeline({
      formsByPhaseId: {
        submit: {
          ...validForm,
          properties: { title: validForm.properties.title },
        },
      },
    });

    expect(screen.queryByRole('link', { name: 'Set up Submit' })).toBeNull();
  });

  it('says a phase that needs setup has no dates yet', () => {
    renderTimeline({
      currentStateId: 'submit',
      phases: [submit, { ...vote, startDate: undefined, endDate: undefined }],
    });

    expect(screen.getByText('No dates yet')).toBeTruthy();
  });

  it('washes a just-added phase once, and says when the wash is done', () => {
    const onHighlightEnd = vi.fn();
    renderTimeline({
      isEditing: true,
      highlightedId: 'row-vote',
      onHighlightEnd,
    });

    const wash = document.querySelector('.animate-highlight-fade');
    expect(wash?.textContent).toContain('Vote');
    expect(wash?.textContent).not.toContain('Submit');

    fireEvent.animationEnd(wash!);
    expect(onHighlightEnd).toHaveBeenCalledTimes(1);
  });

  it('ends the wash at once when the admin prefers reduced motion', () => {
    const matchMedia = window.matchMedia;
    const spy = vi.spyOn(window, 'matchMedia').mockImplementation((query) => ({
      ...matchMedia(query),
      matches: query === '(prefers-reduced-motion: reduce)',
    }));
    const onHighlightEnd = vi.fn();
    try {
      renderTimeline({
        isEditing: true,
        highlightedId: 'row-vote',
        onHighlightEnd,
      });

      expect(onHighlightEnd).toHaveBeenCalled();
    } finally {
      spy.mockRestore();
    }
  });

  it('asks for setup on a collecting phase whose form has a field the editor flags', () => {
    renderTimeline({
      formsByPhaseId: {
        submit: {
          ...validForm,
          properties: {
            ...validForm.properties,
            pick: { type: 'string', title: 'Pick one', 'x-format': 'dropdown' },
          },
        },
      },
    });

    expect(screen.getByRole('link', { name: 'Set up Submit' })).toBeTruthy();
  });

  it('never asks the current phase for setup', () => {
    renderTimeline({ currentStateId: 'submit', formsByPhaseId: {} });

    expect(screen.queryByRole('link', { name: /^Set up/ })).toBeNull();
  });

  it('never asks a past phase for setup, since its fields are locked', () => {
    renderTimeline({
      currentStateId: 'vote',
      phases: [submit, { ...vote, endDate: undefined }],
      formsByPhaseId: {},
    });

    expect(screen.queryByRole('link', { name: 'Set up Submit' })).toBeNull();
    expect(screen.getByText('Submit')).toBeTruthy();
  });

  it('reads forms only for phases after the current one', () => {
    const develop = {
      ...submit,
      id: 'row-develop',
      slug: 'd4e5f6a7',
      phaseId: 'develop',
      name: 'Develop',
      rules: { proposals: { develop: true } },
    };
    renderTimeline({
      currentStateId: 'review',
      phases: [submit, review, develop],
    });

    expect(new Set(forms.requested)).toEqual(new Set(['develop']));
  });

  it('reads every collecting phase before the process starts', () => {
    renderTimeline({ currentStateId: 'vote', hasStarted: false });

    expect(new Set(forms.requested)).toEqual(new Set(['submit']));
  });

  it('gives a participant no setup and no editor links, and reads no forms', () => {
    renderTimeline({ canManage: false, isEditing: true, formsByPhaseId: {} });

    expect(forms.requested).toEqual([]);
    expect(screen.queryByText('Set up')).toBeNull();
    expect(screen.queryByRole('link', { name: /Submit/ })).toBeNull();
  });

  it('makes only the first phase that needs setup the primary action', () => {
    renderTimeline({
      currentStateId: 'submit',
      phases: [
        submit,
        { ...review, endDate: undefined },
        { ...vote, endDate: undefined },
      ],
    });

    const [first, second] = screen.getAllByRole('link', { name: /^Set up/ });
    expect(first?.getAttribute('aria-label')).toBe('Set up Review');
    expect(second?.getAttribute('aria-label')).toBe('Set up Vote');
    expect(first?.className).not.toBe(second?.className);
    // The lead's card is tinted, not only its link.
    const card = (link: Element | undefined) =>
      link?.closest('[data-slot="phase-card-setup"]')?.className;
    expect(card(first)).toContain('bg-accent');
    expect(card(second)).not.toContain('bg-accent');
  });

  it('gives a phase with no row yet no editor link, even when it needs setup', () => {
    renderTimeline({
      isEditing: true,
      formsByPhaseId: {},
      phases: [submit, vote].map((phase) => ({
        ...phase,
        id: null,
        slug: null,
      })),
    });

    expect(screen.queryByRole('link')).toBeNull();
  });

  it('renders phases that have no row id yet', () => {
    renderTimeline({
      phases: [submit, vote].map((phase) => ({
        ...phase,
        id: null,
        slug: null,
      })),
    });

    expect(screen.getAllByRole('listitem')).toHaveLength(2);
  });

  it('lets every phase but the opening submissions move on a draft, whatever its current phase says', () => {
    renderTimeline({
      currentStateId: 'submit',
      hasStarted: false,
      isEditing: true,
      phases: [submit, review, vote],
      reorder: { instanceId: 'instance-1', isDraft: true },
    });

    expect(
      screen
        .getAllByRole('button', { name: /^Move / })
        .map((button) => button.getAttribute('aria-label')),
    ).toEqual(['Move Review', 'Move Vote']);
  });

  it('keeps the phases listed while the reordering tools load', async () => {
    const release = holdDynamicImports();
    await act(async () => {
      renderTimeline({
        hasStarted: false,
        isEditing: true,
        phases: [submit, review, vote],
        reorder: { instanceId: 'instance-1', isDraft: true },
      });
    });

    expect(screen.getByText('Submit')).toBeTruthy();
    expect(screen.getByText('Vote')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Move / })).toBeNull();

    await act(async () => release());
    expect(
      await screen.findAllByRole('button', { name: /^Move / }),
    ).toHaveLength(2);
  });

  it('locks phases up to the current one on a live process', () => {
    renderTimeline({
      currentStateId: 'submit',
      isEditing: true,
      phases: [submit, review, vote],
      reorder: { instanceId: 'instance-1', isDraft: false },
    });

    expect(
      screen
        .getAllByRole('button', { name: /^Move / })
        .map((button) => button.getAttribute('aria-label')),
    ).toEqual(['Move Review', 'Move Vote']);
  });

  it('puts Advance on the phase after the current one only', () => {
    renderTimeline({
      currentStateId: 'submit',
      canAdvance: true,
      phases: [submit, vote, review],
    });

    const advance = screen.getByRole('button', { name: 'Advance' });
    expect(advance.closest('li')?.textContent).toContain('Vote');
  });

  it('asks for setup instead of Advance when the next phase is not ready', () => {
    renderTimeline({
      currentStateId: 'submit',
      canAdvance: true,
      phases: [submit, review],
    });

    expect(screen.queryByRole('button', { name: 'Advance' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Set up Review' })).toBeTruthy();
  });

  it('offers no Advance on a next phase that needs setup and has no editor yet', () => {
    renderTimeline({
      currentStateId: 'submit',
      canAdvance: true,
      phases: [submit, { ...vote, id: null, slug: null, endDate: undefined }],
    });

    expect(screen.getByText('Vote')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Advance' })).toBeNull();
  });

  it.each([
    ['unless the rail allows it', { canAdvance: false }],
    ['from the last phase', { currentStateId: 'vote' }],
    ['while editing', { isEditing: true }],
  ])('offers no Advance %s', (_, props) => {
    renderTimeline({
      currentStateId: 'submit',
      canAdvance: true,
      phases: [submit, vote],
      ...props,
    });

    expect(screen.queryByRole('button', { name: 'Advance' })).toBeNull();
  });

  it('offers Advance before the first phase starts, as the decision page does', () => {
    renderTimeline({
      currentStateId: 'submit',
      canAdvance: true,
      hasStarted: false,
      phases: [submit, vote],
    });

    expect(screen.getByRole('button', { name: 'Advance' })).toBeTruthy();
  });

  it('confirms before advancing out of the current phase', async () => {
    renderTimeline({
      currentStateId: 'submit',
      canAdvance: true,
      phases: [submit, vote],
    });
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: 'Advance' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText('Advance to Vote?')).toBeTruthy();
    expect(transition.mutate).not.toHaveBeenCalled();

    await user.click(within(dialog).getByRole('button', { name: /Advance/ }));
    expect(transition.mutate).toHaveBeenCalledWith({
      instanceId: 'instance-1',
      fromPhaseId: 'submit',
    });
  });
});
