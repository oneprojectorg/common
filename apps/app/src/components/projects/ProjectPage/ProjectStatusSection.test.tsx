// @vitest-environment jsdom
import type { ProjectWithAccess } from '@op/api/encoders';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import en from '@/lib/i18n/dictionaries/en.json';

import { ProjectStatusSection } from './ProjectStatusSection';
import { editableProject } from './projectFixture';

const { setUpdateCadence, capture } = vi.hoisted(() => ({
  setUpdateCadence: vi.fn(),
  capture: vi.fn(),
}));

vi.mock('@op/api/client', () => ({
  trpc: {
    useUtils: () => ({ projects: { get: { setData: vi.fn() } } }),
    projects: {
      setUpdateCadence: {
        useMutation: () => ({ mutate: setUpdateCadence, isPending: false }),
      },
    },
  },
}));

vi.mock('posthog-js', () => ({ default: { capture } }));

vi.mock('@op/logging/client', () => ({
  logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

const t = en.projects.page;
const tCadence = en.projects.cadence;
const NOW = new Date('2026-12-24T12:00:00Z');

const Harness = ({ project }: { project: ProjectWithAccess }) => {
  const [isEditing, setIsEditing] = useState(false);

  return (
    <NextIntlClientProvider locale="en" messages={en} now={NOW} timeZone="UTC">
      <ProjectStatusSection
        project={project}
        isEditing={isEditing}
        canStartEditing={!isEditing}
        onEditingChange={setIsEditing}
      />
    </NextIntlClientProvider>
  );
};

const renderSection = (project: Partial<ProjectWithAccess>) =>
  render(<Harness project={{ ...editableProject, ...project }} />);

describe('ProjectStatusSection', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(cleanup);

  it('says when the next update is due, or since when it is overdue', () => {
    renderSection({
      updateCadence: { kind: 'interval', months: 3 },
      nextUpdateDueOn: '2027-03-10',
    });
    expect(screen.getByText('Next update due Mar 10, 2027')).toBeTruthy();
    cleanup();

    renderSection({
      updateCadence: { kind: 'interval', months: 3 },
      nextUpdateDueOn: '2026-12-01',
      isUpdateOverdue: true,
    });
    expect(screen.getByText('Update overdue, was due Dec 1')).toBeTruthy();
  });

  it('says there is no set cadence only to a person who may post', () => {
    renderSection({ updateCadence: null });
    expect(screen.getByText(t.noSetCadence)).toBeTruthy();
    cleanup();

    renderSection({ updateCadence: null, updateAuthorProfileIds: [] });
    expect(screen.queryByText(t.noSetCadence)).toBeNull();
  });

  it('tells a co-steward who set the cadence and offers no way to change it', () => {
    renderSection({
      updateCadence: { kind: 'interval', months: 6 },
      nextUpdateDueOn: '2027-06-01',
      access: { ...editableProject.access, setUpdateCadence: false },
      process: {
        id: '00000000-0000-4000-8000-000000000009',
        name: 'Neighborhood Budget',
        slug: 'neighborhood-budget',
        isRunByOrganization: true,
        organizationName: 'City Office',
      },
    });

    expect(
      screen.getByText(
        (_, element) =>
          element?.tagName === 'P' &&
          element.textContent ===
            'Every 6 months, set by City Office, which ran the process.',
      ),
    ).toBeTruthy();
    expect(
      screen.queryByRole('button', { name: t.setCadenceAction }),
    ).toBeNull();
  });

  it('saves each change of the cadence at once, and Done closes the picker', async () => {
    const user = userEvent.setup();
    renderSection({
      updateCadence: { kind: 'interval', months: 3 },
      nextUpdateDueOn: '2027-03-10',
      lastUpdatedAt: '2026-12-10T09:00:00.000Z',
    });

    await user.click(screen.getByRole('button', { name: t.setCadenceAction }));

    expect(screen.getByText(t.cadenceEditHeading)).toBeTruthy();
    expect(screen.getByText('Next update due Mar 10, 2027.')).toBeTruthy();
    expect(capture).toHaveBeenCalledWith(
      'project_update_cadence_picker_opened',
      {
        surface: 'project_page',
        process_instance_id: undefined,
        project_id: editableProject.id,
      },
    );

    await user.selectOptions(
      screen.getByRole('combobox', { name: tCadence.monthsLabel }),
      '1',
    );
    expect(setUpdateCadence).toHaveBeenLastCalledWith({
      projectId: editableProject.id,
      updateCadence: { kind: 'interval', months: 1 },
    });

    await user.click(screen.getByRole('radio', { name: /No set cadence/ }));
    expect(setUpdateCadence).toHaveBeenLastCalledWith({
      projectId: editableProject.id,
      updateCadence: null,
    });

    await user.click(screen.getByRole('button', { name: 'Done' }));
    expect(screen.queryByText(t.cadenceEditHeading)).toBeNull();
  });
});
