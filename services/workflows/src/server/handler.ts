import { inngest } from '@op/events';
import { serve } from 'inngest/next';

import * as functions from '../functions';
import { selectFunctions } from './cronGate';

export const getHandler = () =>
  serve({
    client: inngest,
    functions: selectFunctions(Object.values(functions), process.env),
  });
