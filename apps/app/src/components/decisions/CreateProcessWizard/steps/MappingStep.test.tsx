// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';

import en from '@/lib/i18n/dictionaries/en.json';

import type { WizardAnswers } from '../types';
import { MappingStep } from './MappingStep';

// The phase illustrations animate once in view; jsdom has no layout to watch.
vi.stubGlobal(
  'IntersectionObserver',
  class {
    observe() {}
    unobserve() {}
    disconnect() {}
  },
);

const answers = (type: WizardAnswers['type']): WizardAnswers => ({
  type,
  shape: null,
  grantDecision: null,
  subject: null,
  subjectText: '',
  cadence: null,
  submits: null,
  decision: null,
  name: '',
});

describe('MappingStep', () => {
  afterEach(cleanup);

  it.each([
    ['pb', 'Start new, linked proposals'],
    ['grant', 'Start new, linked applications'],
    ['other', 'Start new, linked submissions'],
    [null, 'Start new, linked submissions'],
  ] as const)('names what a %s Development phase starts', (type, feature) => {
    render(
      <NextIntlClientProvider locale="en" messages={en}>
        <MappingStep
          phases={[{ name: 'developApplications', kind: 'develop' }]}
          answers={answers(type)}
        />
      </NextIntlClientProvider>,
    );

    expect(screen.getByText(feature)).toBeTruthy();
  });
});
