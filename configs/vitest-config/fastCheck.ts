import fc from 'fast-check';

// A test that sets `numRuns` itself keeps it; these only change the default.
export const configureFastCheck = () => {
  const numRuns = readInteger(process.env.FC_NUM_RUNS);
  const seed = readInteger(process.env.FC_SEED);

  fc.configureGlobal({
    ...fc.readConfigureGlobal(),
    ...(numRuns === undefined ? {} : { numRuns }),
    ...(seed === undefined ? {} : { seed }),
  });
};

const readInteger = (value: string | undefined): number | undefined => {
  if (value === undefined || value === '') {
    return undefined;
  }
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed)) {
    throw new Error(`Expected an integer, got "${value}"`);
  }
  return parsed;
};
