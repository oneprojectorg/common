import type { ProjectWithAccess } from '@op/api/encoders';
import {
  PROJECT_PHASE_KINDS,
  type ProjectPhaseStatus,
  type ProjectStatus,
  type ProjectStatusKind,
} from '@op/common/client';

/** A status of the default phase list, dropped or archived, as the API returns it. */
export const statusFixture = (id: ProjectStatusKind): ProjectStatus => ({
  id,
  label: null,
  kind: id,
  color: null,
});

/** The default phase list, as the API returns it. */
export const defaultPhasesFixture: ProjectPhaseStatus[] =
  PROJECT_PHASE_KINDS.map((kind) => ({
    id: kind,
    label: null,
    kind,
    color: null,
  }));

/** A project from scratch that the viewer can update and delete. */
export const editableProject: ProjectWithAccess = {
  id: '00000000-0000-4000-8000-000000000001',
  profileId: '00000000-0000-4000-8000-000000000002',
  processInstanceId: null,
  name: 'Community garden',
  slug: 'community-garden',
  description: 'What gets done',
  website: 'https://example.org/',
  headerImage: null,
  location: null,
  stewards: [
    {
      id: '00000000-0000-4000-8000-000000000003',
      name: 'Garden Club',
      slug: 'garden-club',
      type: 'org',
      bio: 'Grows food with neighbours.',
      avatarImage: null,
      acceptedAt: '2026-12-01T10:00:00.000Z',
    },
  ],
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-01T10:00:00.000Z',
  status: statusFixture('not_started'),
  onHold: false,
  statusUpdatedAt: null,
  updateCadence: null,
  nextUpdateDueOn: null,
  isUpdateOverdue: false,
  phases: defaultPhasesFixture,
  phase: statusFixture('not_started'),
  phaseUpdatedAt: null,
  phaseReachedDates: {},
  previousPhase: null,
  archive: null,
  statusReason: null,
  answerableStewardProfileIds: [],
  updateAuthorProfileIds: ['00000000-0000-4000-8000-000000000003'],
  process: null,
  proposals: [],
  amount: null,
  categories: [],
  updateCount: 0,
  lastUpdatedAt: null,
  creators: [
    {
      id: '00000000-0000-4000-8000-000000000003',
      name: 'Garden Club',
      slug: 'garden-club',
      type: 'org',
    },
  ],
  access: { update: true, delete: true, admin: true, setUpdateCadence: true },
};
