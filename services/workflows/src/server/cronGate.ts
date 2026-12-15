import type { InngestFunction } from 'inngest';

type DeploymentEnv = Record<string, string | undefined>;

export const selectFunctions = <TFunction extends InngestFunction.Any>(
  functions: TFunction[],
  env: DeploymentEnv,
): TFunction[] =>
  shouldRegisterCrons(env)
    ? functions
    : functions.filter((fn) => !hasCronTrigger(fn));

const shouldRegisterCrons = (env: DeploymentEnv): boolean =>
  env.VERCEL_ENV === undefined ||
  env.VERCEL_ENV === 'production' ||
  env.VERCEL_GIT_COMMIT_REF === 'dev' ||
  env.INNGEST_CRONS_ENABLED === 'true';

const hasCronTrigger = (fn: InngestFunction.Any): boolean => {
  const triggers: InngestFunction.Trigger<string>[] = fn.opts.triggers ?? [];
  return triggers.some((trigger) => trigger.cron !== undefined);
};
