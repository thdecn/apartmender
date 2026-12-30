import { manualRetryUnavailable, pauseRemaining, retryOnce } from "../../practice-pause.js";

export const scopedPartition = userId => userId + ":slots-v2";

export const pauseExpired = (pausedAt, instant) => pausedAt !== null && pauseRemaining(pausedAt, instant) <= 0;
const ACKNOWLEDGED = new Set(["accepted", "duplicate"]);
const PERMANENT = new Set([
  "invalid_event", "unsupported_version", "assignment_not_found", "instruction_not_found",
  "stale_credential_generation", "event_id_conflict",
]);
const TRANSPORT_ACCESS_BLOCKED = new Set([
  "unauthenticated", "account_denied", "identity_changed", "password_completion_required", "practice_not_ready",
]);
const ACCESS_BLOCKED = new Set([
  "password_change_required", "disabled", "hard_revoked", "missing_identity",
  ...TRANSPORT_ACCESS_BLOCKED,
]);

export function createSessionRecorder({ userId, partitionKey = userId, journal, submit, now = Date.now,
  uuid = () => crypto.randomUUID(), onStatus = () => {},
  ownership = { claim: async () => () => {} }, syncWhenAnotherTabActive = false }) {
  let activeId = null;
  let releaseActive = null;
  let syncing = null;
  let awaitingOwner = null;

  async function releaseVisit() {
    activeId = null;
    const release = releaseActive;
    releaseActive = null;
    await release?.();
  }

  function finalize(partition, id, endedAt, elapsedMs) {
    const marker = partition.open[id];
    if (!marker) return null;
    delete partition.open[id];
    const seconds = Math.floor(Math.max(0, elapsedMs) / 1000);
    if (seconds < 1 || endedAt <= marker.startedAt) return null;
    const event = {
      eventVersion: marker.instructionId ? 2 : 1,
      ...(marker.instructionId ? {instructionId:marker.instructionId} : {}),
      eventId: id,
      assignmentId: marker.assignmentId,
      clientStartedAt: new Date(marker.startedAt).toISOString(),
      clientEndedAt: new Date(endedAt).toISOString(),
      durationSeconds: Math.min(seconds, Math.floor((endedAt - marker.startedAt) / 1000)),
      credentialGeneration: marker.credentialGeneration,
    };
    if (event.durationSeconds < 1) return null;
    partition.queue[id] = { event, pieceVersion: marker.pieceVersion, state: "pending" };
    return event;
  }

  async function sync() {
    if (syncing) {
      await syncing;
      return sync();
    }
    syncing = (async () => {
      const { queue } = await journal.read(partitionKey);
      let hasRejected = Object.values(queue).some((item) => item.state === "rejected");
      for (const [id, queued] of Object.entries(queue)) {
        if (queued.state !== "pending") continue;
        onStatus("syncing");
        let outcome;
        try { outcome = await submit(queued.event); }
        catch { onStatus("retry"); return; }
        if (ACKNOWLEDGED.has(outcome?.outcome) && outcome.eventId === id && outcome.contractVersion === queued.event.eventVersion) {
          await journal.change(partitionKey, (partition) => {
            if (JSON.stringify(partition.queue[id]?.event) === JSON.stringify(queued.event)) {
              delete partition.queue[id];
            }
          });
          onStatus("synced");
        } else if (PERMANENT.has(outcome?.outcome) && outcome.contractVersion === queued.event.eventVersion) {
          await journal.change(partitionKey, (partition) => {
            if (partition.queue[id]) {
              partition.queue[id].state = "rejected";
              partition.queue[id].reason = outcome.outcome;
            }
          });
          hasRejected = true;
        } else if (ACCESS_BLOCKED.has(outcome?.outcome)
          && (outcome.contractVersion === queued.event.eventVersion
            || (outcome.contractVersion === undefined
              && TRANSPORT_ACCESS_BLOCKED.has(outcome.outcome)))) {
          onStatus(outcome.outcome, queued.event.credentialGeneration);
          return;
        } else {
          onStatus("retry");
          return;
        }
      }
      if (hasRejected) onStatus("rejected");
      else if (!Object.keys(queue).length) onStatus("idle");
    })().finally(() => { syncing = null; });
    return syncing;
  }

  async function recoverPeer(id) {
    try {
      const queued = await journal.change(partitionKey, partition => {
        const marker = partition.open[id];
        return marker && finalize(partition, id, marker.lastActiveAt, marker.elapsedMs);
      });
      if (queued) await sync();
    } catch { onStatus("retry"); }
  }

  async function abandoned() {
    if (!ownership.abandoned) return;
    return ownership.abandoned(Object.keys((await journal.read(partitionKey)).open), recoverPeer);
  }

  async function recoverWithLock(release) {
    try {
      const stale = await abandoned();
      await journal.change(partitionKey, (partition) => {
        for (const [id, marker] of Object.entries(partition.open)) {
          if (!stale || stale.has(id)) finalize(partition, id, marker.lastActiveAt, marker.elapsedMs);
        }
      });
    } finally { await release(); }
  }

  function awaitOwnerExit() {
    if (awaitingOwner) return;
    awaitingOwner = (async () => {
      const release = await ownership.claim({ wait: true });
      if (release) {
        await recoverWithLock(release);
        await sync();
      }
    })().catch(() => onStatus("retry")).finally(() => { awaitingOwner = null; });
  }

  return Object.freeze({
    async recover({backgroundSync = false} = {}) {
      const release = await ownership.claim();
      if (release) await recoverWithLock(release);
      else if (ownership.supported !== false) {
        awaitOwnerExit();
        if (!syncWhenAnotherTabActive) return;
      }
      // Home needs the local checkpoint. Weekly Summary also waits for ingestion.
      if (backgroundSync) void sync().catch(() => onStatus("retry"));
      else await sync();
    },
    async open({ assignmentId, instructionId, pieceVersion, credentialGeneration }, authorizeEvent) {
      if (!assignmentId || !pieceVersion || !Number.isSafeInteger(credentialGeneration)
        || credentialGeneration < 1) return false;
      const id = uuid();
      const release = await ownership.claim({eventId:id});
      if (!release) return false;
      let recovered = false;
      try {
        if (authorizeEvent && !(await authorizeEvent(id))) {
          await release();
          return false;
        }
        const stale = await abandoned();
        const startedAt = now();
        await journal.change(partitionKey, (partition) => {
          for (const [openId, marker] of Object.entries(partition.open)) {
            if (stale && !stale.has(openId)) continue;
            finalize(partition, openId, marker.lastActiveAt, marker.elapsedMs);
            recovered = true;
          }
          partition.open[id] = { assignmentId, pieceVersion, credentialGeneration,
            ...(instructionId ? {instructionId} : {}),
            startedAt, lastActiveAt: startedAt, elapsedMs: 0, pausedAt: null };
        });
        activeId = id;
        releaseActive = release;
        if (recovered) void sync().catch(() => onStatus("retry"));
        return true;
      } catch (error) {
        await release();
        throw error;
      }
    },
    async pause(elapsedMs, {lastActiveAt = now(), pausedAt = lastActiveAt, reason = "interrupted"} = {}) {
      if (!activeId) return;
      await journal.change(partitionKey, (partition) => {
        const marker = partition.open[activeId];
        if (!marker) return;
        marker.elapsedMs = elapsedMs;
        marker.lastActiveAt = lastActiveAt;
        marker.pausedAt = pausedAt;
        if (pausedAt === null) delete marker.pauseReason;
        else marker.pauseReason = reason;
      });
    },
    async resume(resumedAt = now()) {
      if (!activeId) return false;
      const resumed = await journal.change(partitionKey, (partition) => {
        const marker = partition.open[activeId];
        if (!marker) return false;
        if (pauseExpired(marker.pausedAt, resumedAt)) {
          finalize(partition, activeId, marker.lastActiveAt, marker.elapsedMs);
          return false;
        }
        marker.pausedAt = null;
        delete marker.pauseReason;
        return true;
      });
      if (!resumed) {
        await releaseVisit();
        void sync().catch(() => onStatus("retry"));
      }
      return resumed;
    },
    async finish(elapsedMs, policy = {}) {
      const {endedAt} = policy;
      if (!activeId) return;
      const id = activeId;
      const finishedAt = endedAt ?? now();
      const commit = () => journal.change(partitionKey, (partition) => {
        const marker = partition.open[id];
        if (!marker) return;
        // The caller can freeze the end instant before a delayed write or retry.
        // Forced exits from ordinary practice still honor the pause marker.
        const paused = endedAt === undefined && marker.pausedAt !== null;
        finalize(partition, id, paused ? marker.lastActiveAt : finishedAt, paused ? marker.elapsedMs : elapsedMs);
      });
      // Without a retry button, retry the same event once, then
      // release ownership so another visit can recover the durable checkpoint.
      if (manualRetryUnavailable(policy)) {
        try { await retryOnce(commit); }
        finally { await releaseVisit(); }
      } else {
        await commit();
        await releaseVisit();
      }
      void sync().catch(() => onStatus("retry"));
    },
    async cancelOpen() {
      if (!activeId) return;
      const id = activeId;
      try { await journal.change(partitionKey, (partition) => { delete partition.open[id]; }); }
      finally { await releaseVisit(); }
    },
    sync,
    async clear(through) {
      if (through === undefined) {
        try { await journal.remove(partitionKey); }
        finally { await releaseVisit(); }
        return;
      }
      const removed = await journal.change(partitionKey, partition => {
        for (const [id, marker] of Object.entries(partition.open)) {
          if (marker.credentialGeneration <= through) delete partition.open[id];
        }
        for (const [id, item] of Object.entries(partition.queue)) {
          if (item.event.credentialGeneration <= through) delete partition.queue[id];
        }
        return activeId && !partition.open[activeId] ? activeId : null;
      });
      if (removed && removed === activeId) await releaseVisit();
    },
  });
}
