import type { User } from '@op/supabase/lib';

import {
  blankInstanceData,
  composeInstanceTemplate,
} from './composeInstanceTemplate';
import {
  createDecisionInstance,
  resolveInstanceCreator,
} from './createInstanceFromTemplate';
import type { CreateInstanceInput } from './schemas/createInstance';
import {
  type DecisionInstanceData,
  createInstanceDataFromTemplate,
} from './schemas/instanceData';
import { isVotingPhase } from './utils/phaseSettings';

export const createInstance = async ({
  draft,
  user,
}: {
  draft: CreateInstanceInput;
  user: User;
}) => {
  const creator = await resolveInstanceCreator(user);

  const instanceData =
    draft.phases.length > 0
      ? withDevelopPlaceholder(
          createInstanceDataFromTemplate({
            template: composeInstanceTemplate(draft),
          }),
        )
      : blankInstanceData(draft);

  return createDecisionInstance({
    ...creator,
    processId: null,
    instanceData,
    name: draft.name,
    phaseForms: {},
  });
};

function withDevelopPlaceholder(
  instanceData: DecisionInstanceData,
): DecisionInstanceData {
  const firstVotingPhase = instanceData.phases.find(isVotingPhase);

  return firstVotingPhase
    ? {
        ...instanceData,
        developPlaceholder: { beforePhaseId: firstVotingPhase.phaseId },
      }
    : instanceData;
}
