const sessionGuard = userId => 'apartmender-practice:' + userId;

// A held Web Lock distinguishes a live Practice visit from an interrupted
// Open marker in another tab. The browser releases it if that tab disappears.
export function createExclusiveSessionOwnership(locks, userId) {
  const name = sessionGuard(userId);

  return Object.freeze({
    supported: Boolean(locks?.request),
    async claim({ wait = false } = {}) {
      if (!locks?.request) return null;
      let resolveClaim;
      const claimed = new Promise((resolve) => { resolveClaim = resolve; });
      let releaseLock;
      const lockHeld = new Promise((resolve) => { releaseLock = resolve; });
      let finishRequest;
      const requestFinished = new Promise((resolve) => { finishRequest = resolve; });
      const options = wait ? { mode: "exclusive" } : { mode: "exclusive", ifAvailable: true };
      void locks.request(name, options, async (lock) => {
        if (!lock) { resolveClaim(null); return; }
        resolveClaim(async () => { releaseLock(); await requestFinished; });
        await lockHeld;
      }).catch(() => resolveClaim(null)).finally(finishRequest);
      return claimed;
    },
  });
}

export class MarkerLocksUnavailable extends Error {}

// Older clients still require exclusive access to sweep
// the whole journal. New visits share that guard and pin their own marker.
export function createSessionMarkerOwnership(locks, userId) {
  const name = sessionGuard(userId);
  if (!locks?.request) return createExclusiveSessionOwnership(null, userId);
  const marker = id => name + ':visit:' + id;
  const watching = new Set();
  return {
    async claim({eventId, wait = false} = {}) {
      return new Promise((resolve,reject) => {
        const options = wait ? {} : {ifAvailable:true};
        const hold = () => new Promise(release => resolve(release));
        const denied = () => eventId ? reject(new MarkerLocksUnavailable()) : resolve(null);
        try {
          locks.request(name, {...options, mode:'shared'}, lock => {
            if (!lock) return resolve(null);
            return eventId ? locks.request(marker(eventId), hold) : hold();
          }).catch(denied);
        } catch { denied(); }
      });
    },
    async abandoned(ids, onExit) {
      // Snapshot IDs first. Each visit pins its unique ID before insertion,
      // so an entry created concurrently can never be mistaken for a crash.
      let snapshot;
      try { snapshot = await locks.query(); }
      catch { throw new MarkerLocksUnavailable(); }
      const held = new Set(snapshot.held.map(lock => lock.name));
      for (const id of ids) {
        if (!held.has(marker(id)) || watching.has(id)) continue;
        watching.add(id);
        // When a peer vanishes, only its own marker becomes recoverable.
        void locks.request(marker(id), () => onExit(id))
          .catch(() => { /* Keep the marker for recovery on the next scan. */ })
          .finally(() => watching.delete(id));
      }
      return new Set(ids.filter(id => !held.has(marker(id))));
    },
  };
}

// Cached clients still import the original exclusive guard by this name.
export { createExclusiveSessionOwnership as createSessionOwnership };
