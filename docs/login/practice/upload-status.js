// Uploads share one status line even when their journal partitions settle independently.
export function createUploadStatus() {
  const states = new Map();
  const priority = ['retry', 'practice_not_ready', 'rejected', 'syncing'];
  return {
    update(key, state) {
      if (state === 'synced' || state === 'idle') states.delete(key);
      else if (priority.includes(state)) states.set(key, state);
      else return state; // An access decision must reach the owning route immediately.
      return this.current();
    },
    isSyncing() {
      return [...states.values()].includes("syncing");
    },
    current() {
      const active = [...states.values()];
      return priority.find(state => active.includes(state)) ?? 'idle';
    },
  };
}
