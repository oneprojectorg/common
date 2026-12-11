import { InngestTestEngine } from '@inngest/test';
import { Events } from '@op/events';
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import { sendPhaseTransitionNotification } from './sendPhaseTransitionNotification';

describe('sendPhaseTransitionNotification', () => {
  it.for([
    Events.phaseTransitioned.name,
    Events.manualSelectionsConfirmed.name,
  ])(
    'reads a %s event sent before the event carried the transition id',
    async (name) => {
      const { error } = await new InngestTestEngine({
        function: sendPhaseTransitionNotification,
      }).execute({
        events: [
          {
            name,
            data: {
              processInstanceId: randomUUID(),
              fromPhaseId: 'submission',
              toPhaseId: 'review',
            },
          },
        ],
      });

      expect(error).toBeUndefined();
    },
  );
});
