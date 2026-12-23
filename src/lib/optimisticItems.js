/**
 * Keeps a cached list right while changes to its items show before they are
 * saved. Going back to a copy of the list from before the change is not enough:
 * after a few quick taps with no signal that copy holds the earlier ones, which
 * were not saved either. So each item is kept as the server has it, and shown
 * that way again once nothing is on its way for it.
 */
export function optimisticItems(queryClient, queryKey) {
  const waiting = new Map();
  const put = (id, change) => queryClient.setQueryData(queryKey,
    (items) => items?.map((item) => (item.id === id ? change(item) : item)));

  return {
    /** For onMutate. */
    async show(id, updates) {
      await queryClient.cancelQueries({ queryKey });
      const entry = waiting.get(id)
        || { saved: queryClient.getQueryData(queryKey)?.find((item) => item.id === id), changes: 0 };
      entry.changes += 1;
      waiting.set(id, entry);
      put(id, (item) => ({ ...item, ...updates }));
    },
    /** For onSuccess, with the row that was saved, and for onError, without. */
    done(id, row) {
      const entry = waiting.get(id);
      if (!entry) return;
      if (row) entry.saved = row;
      entry.changes -= 1;
      if (entry.changes > 0) return;
      waiting.delete(id);
      if (entry.saved) put(id, () => entry.saved);
    },
  };
}
