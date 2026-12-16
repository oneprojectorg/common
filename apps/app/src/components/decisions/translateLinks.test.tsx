// @vitest-environment jsdom
import {
  type ProposalReview,
  ProposalReviewState,
  type FormJsonSchema,
} from '@op/common/client';
import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import en from '../../lib/i18n/dictionaries/en.json';
import { DecisionTranslateLink } from './DecisionTranslateLink';
import {
  DecisionTranslationProvider,
  useDecisionTranslation,
} from './DecisionTranslationContext';
import { AuthorNotesAccordion } from './Review/AuthorNotesAccordion';
import { SubmittedReviewView } from './Review/SubmittedReviewView';
import { RevisionNoteCard } from './RevisionNoteCard';
import { RevisionRequestCard } from './RevisionRequestCard';

/** One held-open request per endpoint, settled by the test. */
type Pending = {
  input: unknown;
  resolve: (data: unknown) => void;
  reject: (error: Error) => void;
};

const { pending, endpoint } = vi.hoisted(() => {
  const pending: Record<string, Pending | undefined> = {};
  const endpoint = (name: string) => ({
    useMutation: () => ({
      mutateAsync: (input: unknown) =>
        new Promise((resolve, reject) => {
          pending[name] = { input, resolve, reject };
        }),
    }),
  });
  return { pending, endpoint };
});

vi.mock('@op/api/client', () => ({
  trpc: {
    translation: {
      translateDecision: endpoint('translateDecision'),
      translateResources: endpoint('translateResources'),
      translateReview: endpoint('translateReview'),
      translateRevisionNote: endpoint('translateRevisionNote'),
      translateRevisionRequest: endpoint('translateRevisionRequest'),
    },
  },
}));

const respond = (name: string, data: unknown) =>
  act(async () => pending[name]?.resolve(data));

const ES =
  'Proponemos construir una huerta comunitaria en el parque central del barrio para que las familias tengan alimentos frescos.';
const EN = 'We propose a community garden in the central park.';

const withIntl = (children: ReactNode) => (
  <NextIntlClientProvider locale="en" messages={en}>
    {children}
  </NextIntlClientProvider>
);

const seeTranslation = () =>
  screen.getByRole('button', { name: 'See translation' });

beforeEach(() => {
  for (const key of Object.keys(pending)) {
    pending[key] = undefined;
  }
});

afterEach(() => {
  cleanup();
});

describe('the process link', () => {
  const Headline = () => {
    const translation = useDecisionTranslation();
    return <h1>{translation?.overviewHeadline ?? ES}</h1>;
  };

  const renderProcess = () => {
    render(
      withIntl(
        <DecisionTranslationProvider
          decisionProfileId="decision-1"
          detectionText={ES}
        >
          <DecisionTranslateLink />
          <Headline />
        </DecisionTranslationProvider>,
      ),
    );
    return userEvent.setup();
  };

  it('translates the overview and resources together', async () => {
    const user = renderProcess();

    await user.click(seeTranslation());
    await act(async () => {
      pending.translateDecision?.resolve({
        overviewHeadline: EN,
        phases: [],
        sourceLocale: 'ES',
        targetLocale: 'en',
      });
      pending.translateResources?.resolve({ translations: {} });
    });

    expect(screen.getByRole('heading').textContent).toBe(EN);
    expect(screen.getByText('Translated from Spanish')).toBeTruthy();
  });

  it('treats a response with nothing translated as a failure', async () => {
    const user = renderProcess();

    await user.click(seeTranslation());
    await act(async () => {
      pending.translateDecision?.resolve({
        phases: [],
        sourceLocale: '',
        targetLocale: 'en',
      });
      pending.translateResources?.resolve({ translations: {} });
    });

    expect(screen.getByText('Translation failed.')).toBeTruthy();
    expect(screen.getByRole('heading').textContent).toBe(ES);
  });

  it('offers nothing without a decision', () => {
    render(
      withIntl(
        <DecisionTranslationProvider detectionText={ES}>
          <DecisionTranslateLink />
        </DecisionTranslationProvider>,
      ),
    );

    expect(screen.queryByRole('button')).toBeNull();
  });
});

describe('the review link', () => {
  const rubric = {
    type: 'object',
    properties: {
      innovation: {
        type: 'integer',
        title: 'Innovation',
        'x-format': 'dropdown',
        oneOf: [{ const: 1, title: '1' }],
      },
    },
  } as const satisfies FormJsonSchema;

  const review: ProposalReview = {
    id: 'review-1',
    assignmentId: 'assignment-1',
    state: ProposalReviewState.SUBMITTED,
    reviewData: { answers: { innovation: 1 }, rationales: { innovation: ES } },
    overallComment: ES,
    submittedAt: null,
    createdAt: null,
    updatedAt: null,
  };

  it('translates the reviewer notes and feedback, not the rubric', async () => {
    const user = userEvent.setup();
    render(
      withIntl(
        <SubmittedReviewView reviewFormSchema={rubric} review={review} />,
      ),
    );

    await user.click(seeTranslation());
    await respond('translateReview', {
      rationales: { innovation: EN },
      overallComment: EN,
    });

    expect(screen.getAllByText(EN)).toHaveLength(2);
    expect(screen.queryByText(ES)).toBeNull();
    expect(screen.getByText('Innovation')).toBeTruthy();
  });
});

describe('the revision request link', () => {
  it('translates the request text', async () => {
    const user = userEvent.setup();
    render(
      withIntl(
        <RevisionRequestCard
          request={{ id: 'request-1', requestComment: ES, requestedAt: null }}
        />,
      ),
    );

    await user.click(seeTranslation());
    await respond('translateRevisionRequest', { requestComment: EN });

    expect(screen.getByText(EN)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'View original' })).toBeTruthy();
  });
});

describe('the author note link', () => {
  const renderNote = () => {
    render(
      withIntl(
        <AuthorNotesAccordion
          notes={[
            {
              id: 'history-1',
              comment: ES,
              respondedAt: new Date().toISOString(),
              requestIds: ['request-1', 'request-2'],
            },
          ]}
          onViewRequests={() => {}}
        />,
      ),
    );
    return userEvent.setup();
  };

  it("shows the author's note translated, and the original again on View original", async () => {
    const user = renderNote();

    await user.click(seeTranslation());
    expect(pending.translateRevisionNote?.input).toEqual({
      requestId: 'request-1',
      targetLocale: 'en',
    });
    await respond('translateRevisionNote', { responseComment: EN });

    expect(screen.getByText(EN)).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'View original' }));

    expect(screen.getByText(ES)).toBeTruthy();
  });

  it('keeps the original note and shows the failure when nothing comes back', async () => {
    const user = renderNote();

    await user.click(seeTranslation());
    await respond('translateRevisionNote', { sourceLocale: '' });

    expect(screen.getByText('Translation failed.')).toBeTruthy();
    expect(screen.getByText(ES)).toBeTruthy();
  });
});

describe('the revision note card link', () => {
  it("translates the author's note", async () => {
    const user = userEvent.setup();
    render(
      withIntl(
        <RevisionNoteCard
          requestId="request-1"
          comment={ES}
          respondedAt={null}
          title="Author's note"
        />,
      ),
    );

    await user.click(seeTranslation());
    await respond('translateRevisionNote', { responseComment: EN });

    expect(screen.getByText(EN)).toBeTruthy();
  });
});
