import { describe, expect, it } from 'vitest';

import {
  getFirstProjectPhaseId,
  parseStoredProjectPhases,
  resolveProjectPhases,
  resolveProjectState,
  resolveProjectStatus,
} from './projectPhases';
import { type ProjectPhase, projectPhasesSchema } from './schemas';

const customPhases: ProjectPhase[] = [
  { id: 'not_started', label: 'Planning', kind: 'not_started' },
  { id: '44b590be', label: 'Construction', kind: 'in_progress' },
  { id: 'complete', label: 'Open', kind: 'complete' },
];

describe('resolveProjectPhases', () => {
  it('gives the default list, with no labels, when the process stores none', () => {
    expect(resolveProjectPhases(null)).toEqual([
      { id: 'not_started', label: null, kind: 'not_started' },
      { id: 'in_progress', label: null, kind: 'in_progress' },
      { id: 'complete', label: null, kind: 'complete' },
      { id: 'dropped', label: null, kind: 'dropped' },
    ]);
  });

  it('gives the stored list as it is', () => {
    expect(resolveProjectPhases(customPhases)).toEqual(customPhases);
  });
});

describe('resolveProjectStatus', () => {
  const phases = resolveProjectPhases(customPhases);

  it('reads the label and kind of a phase in the list', () => {
    expect(resolveProjectStatus({ phases, statusId: '44b590be' })).toEqual({
      id: '44b590be',
      label: 'Construction',
      kind: 'in_progress',
    });
  });

  it('keeps archived outside the list', () => {
    expect(resolveProjectStatus({ phases, statusId: 'archived' })).toEqual({
      id: 'archived',
      label: null,
      kind: 'archived',
    });
  });

  it('reads a default id that the list left out as its own kind', () => {
    expect(resolveProjectStatus({ phases, statusId: 'dropped' })).toEqual({
      id: 'dropped',
      label: null,
      kind: 'dropped',
    });
  });

  it('throws for an id that no list has', () => {
    expect(() =>
      resolveProjectStatus({ phases, statusId: 'deadbeef' }),
    ).toThrow('Unknown project status');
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
  });
});

describe('projectPhasesSchema', () => {
  const phase = (id: string, kind: ProjectPhase['kind'] = 'in_progress') => ({
    id,
    label: `Phase ${id}`,
    kind,
  });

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

  it('refuses a list of dropped phases only', () => {
    expect(
      projectPhasesSchema.safeParse([
        phase('a', 'dropped'),
        phase('b', 'dropped'),
      ]).success,
    ).toBe(false);
  });

  it('refuses an empty label, a label over 60 characters, archived and an id with other characters', () => {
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
    expect(
      projectPhasesSchema.safeParse([phase('archived'), phase('b')]).success,
    ).toBe(false);
    expect(
      projectPhasesSchema.safeParse([phase('on_hold'), phase('b')]).success,
    ).toBe(false);
    expect(
      projectPhasesSchema.safeParse([phase('Design'), phase('b')]).success,
    ).toBe(false);
  });

  it('takes a null label for a default phase and refuses it for any other phase', () => {
    expect(
      projectPhasesSchema.safeParse([
        { ...phase('not_started', 'not_started'), label: null },
        { ...phase('complete', 'complete'), label: null },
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
  it('gives the phase of a project on hold, and says it is on hold', () => {
    expect(
      resolveProjectState({
        phases: customPhases,
        statusId: 'on_hold',
        phaseId: '44b590be',
      }),
    ).toEqual({
      status: { id: '44b590be', label: 'Construction', kind: 'in_progress' },
      onHold: true,
    });
  });

  it('gives the latest status of a project that is not on hold', () => {
    expect(
      resolveProjectState({
        phases: customPhases,
        statusId: 'complete',
        phaseId: 'complete',
      }),
    ).toEqual({
      status: { id: 'complete', label: 'Open', kind: 'complete' },
      onHold: false,
    });
  });

  it('gives archived over the phase, and no hold, for an archived project', () => {
    expect(
      resolveProjectState({
        phases: customPhases,
        statusId: 'archived',
        phaseId: '44b590be',
      }),
    ).toEqual({
      status: { id: 'archived', label: null, kind: 'archived' },
      onHold: false,
    });
  });
});
