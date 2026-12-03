// @vitest-environment jsdom
import type { SortableProps } from '@op/sense/Sortable';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';

import en from '../../../../../lib/i18n/dictionaries/en.json';
import {
  OVERALL_RECOMMENDATION_KEY,
  type RubricTemplateSchema,
  type RubricUpdate,
  addCriterion,
  createEmptyRubricTemplate,
  enableOverallRecommendation,
} from '../../../rubricTemplate';
import { RubricCriteriaEditor } from './RubricCriteriaEditor';

// dnd-kit needs layout jsdom has none of; this stands in for a finished drag, keyboard or pointer.
vi.mock('@op/sense/Sortable', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  Sortable: <T extends { id: string | number }>({
    items,
    onChange,
    children,
  }: SortableProps<T>) => (
    <div>
      {items.map((item) => (
        <div key={item.id}>{children(item, controls(item.id))}</div>
      ))}
      <button type="button" onClick={() => onChange([...items].reverse())}>
        Reverse
      </button>
    </div>
  ),
}));

const controls = (id: string | number) => ({
  dragHandleProps: {
    ref: () => {},
    tabIndex: 0,
    role: 'button',
    'aria-roledescription': 'sortable',
    'aria-describedby': `handle-${id}`,
    'aria-disabled': false,
    'aria-pressed': undefined,
  },
  isDragging: false,
  isDropTarget: false,
  index: 0,
});

afterEach(cleanup);

describe('RubricCriteriaEditor', () => {
  it('reorders criteria and keeps the overall recommendation last', () => {
    const scored = enableOverallRecommendation(
      addCriterion(
        addCriterion(
          createEmptyRubricTemplate(),
          'clarity',
          'scored',
          'Clarity',
        ),
        'impact',
        'yes_no',
        'Impact',
      ),
    );
    let rubric: RubricTemplateSchema = {
      ...scored,
      properties: { ...scored.properties, legacy: { type: 'array' } },
      'x-field-order': [...(scored['x-field-order'] ?? []), 'legacy'],
    };
    const onChange = vi.fn((update: RubricUpdate) => {
      rubric = update(rubric);
    });
    render(
      <NextIntlClientProvider locale="en" messages={en}>
        <RubricCriteriaEditor rubric={rubric} onChange={onChange} />
      </NextIntlClientProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Reverse' }));

    expect(rubric['x-field-order']).toEqual([
      'impact',
      'clarity',
      'legacy',
      OVERALL_RECOMMENDATION_KEY,
    ]);
  });
});
