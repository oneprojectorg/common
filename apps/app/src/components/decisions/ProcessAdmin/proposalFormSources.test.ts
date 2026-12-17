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

  it('leaves out the current process and processes the user does not manage', () => {
    expect(
      getProposalFormSources({
        decisions: [
          decision('current', {
            phases: [{ phaseId: 'collect', rules: submit }],
          }),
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
});
