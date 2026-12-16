import { db } from '@op/db/client';
import { ProcessStatus, processInstances } from '@op/db/schema';
import { eq, sql } from 'drizzle-orm';
import { vi } from 'vitest';

export const completeDecisionDuring = async <T>({
  instanceId,
  write,
}: {
  instanceId: string;
  write: () => Promise<T>;
}): Promise<PromiseSettledResult<Awaited<T>>> => {
  let markLocked = (_pid: number) => {};
  const locked = new Promise<number>((resolve) => {
    markLocked = resolve;
  });
  let releaseLock = () => {};
  const released = new Promise<void>((resolve) => {
    releaseLock = resolve;
  });

  const holder = db.transaction(async (tx) => {
    const [backend] = await tx.execute(sql`select pg_backend_pid() as pid`);
    await tx
      .select({ id: processInstances.id })
      .from(processInstances)
      .where(eq(processInstances.id, instanceId))
      .for('update');
    await tx
      .update(processInstances)
      .set({ status: ProcessStatus.COMPLETED })
      .where(eq(processInstances.id, instanceId));
    markLocked(Number(backend?.pid));
    await released;
  });
  const holderPid = await locked;

  let settled = false;
  const outcome = Promise.allSettled([write()]).then(([result]) => {
    settled = true;
    return result;
  });

  try {
    await vi.waitFor(
      async () => {
        if (!settled && (await countBackendsWaitingOn(holderPid)) < 1) {
          throw new Error('The write has neither settled nor blocked yet');
        }
      },
      { timeout: 10_000, interval: 25 },
    );
  } finally {
    releaseLock();
    await holder;
  }

  return outcome;
};

const countBackendsWaitingOn = async (pid: number) => {
  const [row] = await db.execute(sql`
    with recursive waiting(pid) as (
      select pid from pg_stat_activity
      where ${pid}::int = any(pg_blocking_pids(pid))
      union
      select activity.pid from pg_stat_activity activity
      join waiting on waiting.pid = any(pg_blocking_pids(activity.pid))
    )
    select count(*)::int as count from waiting
  `);
  return Number(row?.count);
};
