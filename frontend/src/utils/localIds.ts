export const createLocalId = (existingIds: Iterable<number> = []) => {
  const usedIds = existingIds instanceof Set ? existingIds : new Set(existingIds);
  let id = -Date.now();

  while (usedIds.has(id)) {
    id -= 1;
  }

  return id;
};

// Guest line IDs also identify retries across devices signed into the same account.
export const createGuestLineId = (usedIds: Set<number>) => {
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    const words = crypto.getRandomValues(new Uint32Array(2));
    const id = -((words[0] & 0x1fffff) * 0x100000000 + words[1]);
    if (id !== 0 && !usedIds.has(id)) return id;
  }
  return createLocalId(usedIds);
};
