import { describe, expect, it } from 'vitest';

import {
  getFirstProjectPhaseId,
  parseStoredProjectPhases,
  resolveProjectPhases,
  resolveProjectState,
  resolveProjectStatus,
} from './projectPhases';
import {
  type ProjectPhase,
  getProjectPhaseKind,
  projectPhasesSchema,
} from './schemas';

const customPhases: ProjectPhase[] = [
  { id: 'not_started', label: 'Planning', color: null },
  { id: '44b590be', label: 'Construction', color: 'blue' },
  { id: 'complete', label: 'Open', color: null },
];

describe('getProjectPhaseKind', () => {
  it('makes the first phase not started, the last complete and each phase between in progress', () => {
    expect(
      [0, 1, 2, 3].map((index) =>
        getProjectPhaseKind({ index, phaseCount: 4 }),
      ),
    ).toEqual(['not_started', 'in_progress', 'in_progress', 'complete']);
  });

  it('makes a list of two phases not started, then complete', () => {
    expect(
      [0, 1].map((index) => getProjectPhaseKind({ index, phaseCount: 2 })),
    ).toEqual(['not_started', 'complete']);
  });
});

describe('resolveProjectPhases', () => {
  it('gives the default list, with no labels and no colors, when the process stores none', () => {
    expect(resolveProjectPhases(null)).toEqual([
      { id: 'not_started', label: null, color: null, kind: 'not_started' },
      { id: 'in_progress', label: null, color: null, kind: 'in_progress' },
      { id: 'complete', label: null, color: null, kind: 'complete' },
    ]);
  });

  it('gives the stored list with the kind of each phase from its place', () => {
    expect(resolveProjectPhases(customPhases)).toEqual([
      { ...customPhases[0], kind: 'not_started' },
      { ...customPhases[1], kind: 'in_progress' },
      { ...customPhases[2], kind: 'complete' },
    ]);
  });

  it('gives the kind of the place, not of the id, when a default id moves', () => {
    expect(
      resolveProjectPhases([...customPhases].reverse()).map(({ id, kind }) => ({
        id,
        kind,
      })),
    ).toEqual([
      { id: 'complete', kind: 'not_started' },
      { id: '44b590be', kind: 'in_progress' },
      { id: 'not_started', kind: 'complete' },
    ]);
  });
});

describe('resolveProjectStatus', () => {
  const phases = resolveProjectPhases(customPhases);

  it('reads the label, kind and color of a phase in the list', () => {
    expect(resolveProjectStatus({ phases, statusId: '44b590be' })).toEqual({
      id: '44b590be',
      label: 'Construction',
      kind: 'in_progress',
      color: 'blue',
    });
  });

  it('keeps archived and dropped outside the list', () => {
    expect(resolveProjectStatus({ phases, statusId: 'archived' })).toEqual({
      id: 'archived',
      label: null,
      kind: 'archived',
      color: null,
    });
    expect(resolveProjectStatus({ phases, statusId: 'dropped' })).toEqual({
      id: 'dropped',
      label: null,
      kind: 'dropped',
      color: null,
    });
  });

  it('reads a default id that the list left out as its own kind', () => {
    expect(
      resolveProjectStatus({
        phases: resolveProjectPhases([
          { id: 'a1', label: 'Design', color: null },
          { id: 'b2', label: 'Build', color: null },
        ]),
        statusId: 'in_progress',
      }),
    ).toEqual({
      id: 'in_progress',
      label: null,
      kind: 'in_progress',
      color: null,
    });
  });

  it('reads an id that the list does not have, a dropped phase of an old list, as dropped', () => {
    expect(resolveProjectStatus({ phases, statusId: 'deadbeef' })).toEqual({
      id: 'dropped',
      label: null,
      kind: 'dropped',
      color: null,
    });
  });
});

describe('getFirstProjectPhaseId', () => {
  it('gives the first phase of the list', () => {
    expect(getFirstProjectPhaseId(resolveProjectPhases(null))).toBe(
      'not_started',
    );
    expect(
      getFirstProjectPhaseId(resolveProjectPhases([...customPhases].reverse())),
    ).toBe('complete');
  });
});

describe('parseStoredProjectPhases', () => {
  it('reads config.projectPhases, and null when the process has none', () => {
    expect(
      parseStoredProjectPhases({ config: { projectPhases: customPhases } }),
    ).toEqual(customPhases);
    expect(parseStoredProjectPhases({ config: { isPrivate: true } })).toBe(
      null,
    );
    expect(parseStoredProjectPhases(null)).toBe(null);
  });

  it('reads a list that does not parse as none', () => {
    expect(
      parseStoredProjectPhases({ config: { projectPhases: [{ id: 'x' }] } }),
    ).toBe(null);
    expect(
      parseStoredProjectPhases({ config: { projectPhases: 'not a list' } }),
    ).toBe(null);
  });

  it('reads an old list without its kinds and its dropped phases, with no colors', () => {
    expect(
      parseStoredProjectPhases({
        config: {
          projectPhases: [
            { id: 'not_started', label: null, kind: 'not_started' },
            { id: 'a1b2c3d4', label: 'Build', kind: 'in_progress' },
            { id: 'e5f6a7b8', label: 'Stopped', kind: 'dropped' },
            { id: 'complete', label: 'Open', kind: 'complete' },
            { id: 'dropped', label: null, kind: 'dropped' },
          ],
        },
      }),
    ).toEqual([
      { id: 'not_started', label: null, color: null },
      { id: 'a1b2c3d4', label: 'Build', color: null },
      { id: 'complete', label: 'Open', color: null },
    ]);
  });

  it('reads an old list with fewer than two phases left as none', () => {
    expect(
      parseStoredProjectPhases({
        config: {
          projectPhases: [
            { id: 'a1b2c3d4', label: 'Build', kind: 'in_progress' },
            { id: 'dropped', label: null, kind: 'dropped' },
          ],
        },
      }),
    ).toBe(null);
  });

  it('reads a color it does not know as none', () => {
    expect(
      parseStoredProjectPhases({
        config: {
          projectPhases: [
            { id: 'a1', label: 'Design', color: 'magenta' },
            { id: 'b2', label: 'Build', color: 'teal' },
          ],
        },
      }),
    ).toEqual([
      { id: 'a1', label: 'Design', color: null },
      { id: 'b2', label: 'Build', color: 'teal' },
    ]);
  });
});

describe('projectPhasesSchema', () => {
  const phase = (id: string) => ({ id, label: `Phase ${id}` });

  it('takes 2 to 10 phases', () => {
    expect(projectPhasesSchema.safeParse([phase('a')]).success).toBe(false);
    expect(
      projectPhasesSchema.safeParse([phase('a'), phase('b')]).success,
    ).toBe(true);
    expect(
      projectPhasesSchema.safeParse(
        Array.from({ length: 11 }, (_, index) => phase(`p${index}`)),
      ).success,
    ).toBe(false);
  });

  it('refuses two phases with one id', () => {
    expect(
      projectPhasesSchema.safeParse([phase('a'), phase('a')]).success,
    ).toBe(false);
  });

  it('gives a phase with no color a null color, takes a known color, and drops a kind', () => {
    expect(
      projectPhasesSchema.parse([
        { ...phase('a'), kind: 'dropped' },
        { ...phase('b'), color: 'purple' },
      ]),
    ).toEqual([
      { ...phase('a'), color: null },
      { ...phase('b'), color: 'purple' },
    ]);
    expect(
      projectPhasesSchema.safeParse([
        { ...phase('a'), color: 'magenta' },
        phase('b'),
      ]).success,
    ).toBe(false);
  });

  it('refuses an empty label, a label over 60 characters, a reserved status and an id with other characters', () => {
    expect(
      projectPhasesSchema.safeParse([
        { ...phase('a'), label: '  ' },
        phase('b'),
      ]).success,
    ).toBe(false);
    expect(
      projectPhasesSchema.safeParse([
        { ...phase('a'), label: 'x'.repeat(61) },
        phase('b'),
      ]).success,
    ).toBe(false);
    for (const reserved of ['archived', 'on_hold', 'dropped']) {
      expect(
        projectPhasesSchema.safeParse([phase(reserved), phase('b')]).success,
      ).toBe(false);
    }
    expect(
      projectPhasesSchema.safeParse([phase('Design'), phase('b')]).success,
    ).toBe(false);
  });

  it('takes a null label for a default phase and refuses it for any other phase', () => {
    expect(
      projectPhasesSchema.safeParse([
        { ...phase('not_started'), label: null },
        { ...phase('complete'), label: null },
      ]).success,
    ).toBe(true);
    expect(
      projectPhasesSchema.safeParse([
        { ...phase('a1b2c3d4'), label: null },
        phase('b'),
      ]).success,
    ).toBe(false);
  });
});

describe('resolveProjectState', () => {
  const phases = resolveProjectPhases(customPhases);

  it('gives the phase of a project on hold, and says it is on hold', () => {
    expect(
      resolveProjectState({ phases, statusId: 'on_hold', phaseId: '44b590be' }),
    ).toEqual({
      status: {
        id: '44b590be',
        label: 'Construction',
        kind: 'in_progress',
        color: 'blue',
      },
      onHold: true,
    });
  });

  it('gives the latest status of a project that is not on hold', () => {
    expect(
      resolveProjectState({
        phases,
        statusId: 'complete',
        phaseId: 'complete',
      }),
    ).toEqual({
      status: { id: 'complete', label: 'Open', kind: 'complete', color: null },
      onHold: false,
    });
  });

  it('gives archived or dropped over the phase, and no hold', () => {
    for (const statusId of ['archived', 'dropped'] as const) {
      expect(
        resolveProjectState({ phases, statusId, phaseId: '44b590be' }),
      ).toEqual({
        status: { id: statusId, label: null, kind: statusId, color: null },
        onHold: false,
      });
    }
  });
});
