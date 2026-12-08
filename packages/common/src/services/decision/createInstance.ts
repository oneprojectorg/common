import type { User } from '@op/supabase/lib';

import { ValidationError } from '../../utils';
import {
  blankInstanceData,
  composeInstanceTemplate,
  getDevelopStepIndex,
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

export const createInstance = async ({
  draft,
  user,
}: {
  draft: CreateInstanceInput;
  user: User;
}) => {
  const developStepIndex = getDevelopStepIndex(draft.phases);
  const creator = await resolveInstanceCreator(user);

  const instanceData =
    draft.phases.length > 0
      ? withDevelopPlaceholder({
          instanceData: createInstanceDataFromTemplate({
            template: composeInstanceTemplate(draft),
          }),
          developStepIndex,
        })
      : blankInstanceData(draft);

  return createDecisionInstance({
    ...creator,
    processId: null,
    instanceData,
    name: draft.name,
    phaseForms: {},
  });
};

function withDevelopPlaceholder({
  instanceData,
  developStepIndex,
}: {
  instanceData: DecisionInstanceData;
  developStepIndex: number;
}): DecisionInstanceData {
  if (developStepIndex === -1) {
    return instanceData;
  }

  const nextPhase = instanceData.phases[developStepIndex];
  if (!nextPhase) {
    throw new ValidationError('No phase follows the develop step', {
      phases: 'Add a phase after the develop step',
    });
  }

  return {
    ...instanceData,
    developPlaceholder: { beforePhaseId: nextPhase.phaseId },
  };
}
