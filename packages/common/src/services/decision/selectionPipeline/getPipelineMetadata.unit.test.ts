import { describe, expect, it } from 'vitest';

import { buildProposalRow } from '../../../../testing/helpers/proposalRows';
import { setValueByPath } from './expressionEvaluator';
import {
  getPipelineMetadata,
  getSelectionMetadata,
} from './getPipelineMetadata';

describe('getPipelineMetadata', () => {
  it('returns a copy of the metadata a block wrote', () => {
    const proposal = buildProposalRow({ id: 'p' });
    setValueByPath(proposal, 'metadata.rankPoints', 7);

    const metadata = getPipelineMetadata(proposal);

    expect(metadata).toEqual({ rankPoints: 7 });
    metadata.rankPoints = 0;
    expect(getPipelineMetadata(proposal)).toEqual({ rankPoints: 7 });
  });

  it('returns nothing for a row no block wrote on', () => {
    expect(getPipelineMetadata(buildProposalRow({ id: 'p' }))).toEqual({});
  });

  it.each([null, [1], 'text'])(
    'returns nothing when metadata is %j rather than an object',
    (metadata) => {
      const proposal = buildProposalRow({ id: 'p' });
      setValueByPath(proposal, 'metadata', metadata);

      expect(getPipelineMetadata(proposal)).toEqual({});
    },
  );
});

describe('getSelectionMetadata', () => {
  const scored = (id: string, rankPoints: number) => {
    const proposal = buildProposalRow({ id });
    setValueByPath(proposal, 'metadata.rankPoints', rankPoints);
    return proposal;
  };

  it('places proposals scored by rank in the order the pipeline left them', () => {
    const metadata = getSelectionMetadata({
      selected: [scored('first', 9), scored('second', 4)],
      isPlacedByBudget: false,
    });

    expect([...metadata]).toEqual([
      ['first', { rankPoints: 9, position: 1 }],
      ['second', { rankPoints: 4, position: 2 }],
    ]);
  });

  it('keeps the place a budget block gave, which counts the proposals it skipped', () => {
    const funded = scored('funded', 4);
    setValueByPath(funded, 'metadata.position', 3);

    const metadata = getSelectionMetadata({
      selected: [funded],
      isPlacedByBudget: true,
    });

    expect(metadata.get('funded')).toEqual({ rankPoints: 4, position: 3 });
  });

  it('gives no place to proposals the pipeline did not score by rank', () => {
    const metadata = getSelectionMetadata({
      selected: [buildProposalRow({ id: 'passed' })],
      isPlacedByBudget: false,
    });

    expect(metadata.get('passed')).toEqual({});
  });
});
