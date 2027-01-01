// A current-actor, memory-only view of the additive own-row visibility read.
function createStudentVisibilitySetting(setting, { identity, request, expectedActorId, onInvalidated = () => {}, timeoutMs = 15000 }) {
  if (!["warm_up", "ear_training"].includes(setting)) throw new TypeError("Unknown Student setting");
  let generation = 0, closed = false;
  const denied = () => ({ outcome: `${setting}_access_denied` });
  const unavailable = () => ({ outcome: `${setting}_setting_unavailable` });
  const unauthenticated = () => ({ outcome: "unauthenticated" });
  const authFailure = value => value.outcome === "auth_unavailable" ? unavailable()
    : value.outcome === "unauthenticated" ? unauthenticated() : denied();
  function authChanged(actorId) {
    if (!closed && actorId !== expectedActorId) {
      closed = true; generation++;
      // A recovery notification supplies no actor. Only a different
      // authenticated ID confirms the previous Student has changed.
      onInvalidated(activityActorChange(actorId,expectedActorId));
    }
  }
  async function read() {
    if (closed) return denied();
    const epoch = ++generation;
    const stale = () => closed || epoch !== generation;
    let timer;
    function checkActor(actor) {
      // A timeout prevents rendering, but cannot undo a confirmed change.
      if (actor.outcome === 'authenticated' && (!expectedActorId || actor.userId !== expectedActorId)) {
        authChanged(actor.userId);
        return denied();
      }
      if (stale()) return denied();
      return actor.outcome === 'authenticated' ? null : authFailure(actor);
    }
    const load = async () => {
      const failure = checkActor(await identity());
      if (failure) return failure;
      const result = await request(`student_${setting}_v1`, {});
      if (stale()) return denied();
      // Known denial must survive a later Auth outage or timeout.
      if (result.status === 401) return unauthenticated();
      if (result.status === 403 || result.error?.code === "42501") return denied();
      const changed = checkActor(await identity());
      if (changed) return changed;
      if (result.error || result.status >= 400) return unavailable();
      const value = result.data;
      if (value === null || value === undefined) return unavailable();
      if (typeof value !== "object" || Array.isArray(value) || Object.keys(value).length !== 1
        || !Object.hasOwn(value, "enabled") || typeof value.enabled !== "boolean") {
        return { outcome: `${setting}_setting_invalid` };
      }
      return { outcome: `${setting}_setting_loaded`, enabled: value.enabled };
    };
    try {
      return await Promise.race([load(), new Promise(resolve => {
        timer = setTimeout(() => { if (!stale()) generation++; resolve(unavailable()); }, timeoutMs);
      })]);
    } catch { return stale() ? denied() : unavailable(); }
    finally { clearTimeout(timer); }
  }
  return Object.freeze({ read, authChanged, destroy() { closed = true; generation++; } });
}

export const createWarmUpSetting = options => createStudentVisibilitySetting("warm_up", options);
export const createEarTrainingSetting = options => createStudentVisibilitySetting("ear_training", options);

export const activityActorChange = (actor, expected) => ({actorChanged:Boolean(actor && actor !== expected)});
export const activityAccessStatus = reason => reason?.actorChanged ? 'identity_changed' : 'unauthenticated';

export function invalidateActivity(isDisposed, dispose, onAccessLost) {
  return reason => {
    if (isDisposed()) return;
    dispose();
    onAccessLost(activityAccessStatus(reason));
  };
}
