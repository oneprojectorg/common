import { describe, expect, it, vi } from 'vitest';

import { createSaveQueue } from './saveQueue';

const deferred = () => {
  let resolve!: () => void;
  const promise = new Promise<void>((res) => {
    resolve = res;
  });
  return { promise, resolve };
};

const mergeLists = (pending: string[], next: string[]) => [...pending, ...next];

describe('createSaveQueue', () => {
  it('runs a queued item and fires onIdle once after it settles', async () => {
    const run = vi.fn().mockResolvedValue(undefined);
    const onIdle = vi.fn();
    const save = createSaveQueue<string[]>({ run, merge: mergeLists, onIdle });

    save(['a']);

    await vi.waitFor(() => expect(onIdle).toHaveBeenCalledTimes(1));
    expect(run).toHaveBeenCalledTimes(1);
    expect(run).toHaveBeenCalledWith(['a']);
  });

  it('merges items queued while a save is in flight into one later run', async () => {
    const gate = deferred();
    const runs: string[][] = [];
    const run = vi.fn((item: string[]) => {
      runs.push(item);
      return runs.length === 1 ? gate.promise : Promise.resolve();
    });
    const onIdle = vi.fn();
    const save = createSaveQueue<string[]>({ run, merge: mergeLists, onIdle });

    save(['a']);
    save(['b']);
    save(['c']);
    expect(run).toHaveBeenCalledTimes(1);

    gate.resolve();
    await vi.waitFor(() => expect(onIdle).toHaveBeenCalledTimes(1));
    expect(runs).toEqual([['a'], ['b', 'c']]);
  });

  it('keeps saving after a rejected save and still reports idle each burst', async () => {
    const run = vi
      .fn()
      .mockRejectedValueOnce(new Error('save failed'))
      .mockResolvedValue(undefined);
    const onIdle = vi.fn();
    const save = createSaveQueue<string[]>({ run, merge: mergeLists, onIdle });

    save(['a']);
    await vi.waitFor(() => expect(onIdle).toHaveBeenCalledTimes(1));

    save(['b']);
    await vi.waitFor(() => expect(onIdle).toHaveBeenCalledTimes(2));
    expect(run).toHaveBeenCalledTimes(2);
    expect(run).toHaveBeenLastCalledWith(['b']);
  });
});
