type ShownPickState = 'all' | 'some' | 'none';

export function getShownPickState({
  shownIds,
  pickedIds,
}: {
  shownIds: readonly string[];
  pickedIds: ReadonlySet<string>;
}): ShownPickState {
  const pickedShownCount = shownIds.filter((id) => pickedIds.has(id)).length;
  if (pickedShownCount === 0) {
    return 'none';
  }
  return pickedShownCount === shownIds.length ? 'all' : 'some';
}

/** Picks or unpicks the shown proposals and keeps every other pick. */
export function setShownPicked({
  shownIds,
  pickedIds,
  isPicked,
}: {
  shownIds: readonly string[];
  pickedIds: ReadonlySet<string>;
  isPicked: boolean;
}): ReadonlySet<string> {
  const next = new Set(pickedIds);
  for (const id of shownIds) {
    if (isPicked) {
      next.add(id);
    } else {
      next.delete(id);
    }
  }
  return next;
}

export function togglePicked({
  id,
  pickedIds,
}: {
  id: string;
  pickedIds: ReadonlySet<string>;
}): ReadonlySet<string> {
  const next = new Set(pickedIds);
  if (next.has(id)) {
    next.delete(id);
  } else {
    next.add(id);
  }
  return next;
}
