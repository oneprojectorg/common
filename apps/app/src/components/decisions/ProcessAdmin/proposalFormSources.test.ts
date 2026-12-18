import { describe, expect, it } from 'vitest';

import {
  type ProposalFormSourceDecision,
  getProposalFormSources,
} from './proposalFormSources';

type Phases = ProposalFormSourceDecision['processInstance']['instanceData'];

const decision = (
  id: string,
  instanceData: Phases,
  admin = true,
): ProposalFormSourceDecision => ({
  name: `Process ${id}`,
  processInstance: { id, access: { admin }, instanceData },
});

const submit = { proposals: { submit: true } };

describe('getProposalFormSources', () => {
  it('lists each phase that takes submissions', () => {
    const sources = getProposalFormSources({
      decisions: [
        decision('a', {
          phases: [
            { phaseId: 'collect', name: 'Collect', rules: submit },
            { phaseId: 'review', name: 'Review' },
          ],
        }),
      ],
      currentProcessInstanceId: 'current',
    });

    expect(sources).toEqual([
      {
        key: 'a:collect',
        processInstanceId: 'a',
        phaseId: 'collect',
        processName: 'Process a',
        phaseName: 'Collect',
      },
    ]);
  });

  it('leaves out the current process', () => {
    expect(
      getProposalFormSources({
        decisions: [
          decision('current', {
            phases: [{ phaseId: 'collect', rules: submit }],
          }),
        ],
        currentProcessInstanceId: 'current',
      }),
    ).toEqual([]);
  });

  it('leaves out a process the user does not manage', () => {
    expect(
      getProposalFormSources({
        decisions: [
          decision(
            'a',
            { phases: [{ phaseId: 'collect', rules: submit }] },
            false,
          ),
        ],
        currentProcessInstanceId: 'current',
      }),
    ).toEqual([]);
  });

  it('names an unnamed phase by its id, and skips a process with no phases', () => {
    const sources = getProposalFormSources({
      decisions: [
        decision('a', {}),
        decision('b', { phases: [{ phaseId: 'collect', rules: submit }] }),
      ],
      currentProcessInstanceId: 'current',
    });

    expect(sources.map((source) => source.phaseName)).toEqual(['collect']);
  });
});
