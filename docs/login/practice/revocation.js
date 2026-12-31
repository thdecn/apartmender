import { createSessionJournal } from './session-journal.js?coordination=1&handoff=1&recovery=1';
import { createSessionRecorder, scopedPartition } from './session-recorder.js?coordination=1&passages=1&visits=1&handoff=1&recovery=1';
// A cached entry can still own the unversioned module's memory journal.
import {clearAttempts as clearCachedAttempts, hasMemoryAttempts as cachedPending} from './coordination/attempts.js';
import { clearSummary, safeLocalStorage } from './weekly-summary-cache.js?recall=1';
import { clearRecall } from './recall-journal.js';
import { clearMaterial } from './material-storage.js';
import { clearAttempts, hasMemoryAttempts } from './coordination/attempts.js?recall=1';

export const revokesPractice = status => status === 'hard_revoked' || status === 'missing_identity';
// A 401 is local to the tab and must not stop another authenticated tab.
export const blocksPracticeTabs = status => revokesPractice(status) ||
  ['account_denied','disabled','password_change_required'].includes(status);

const noticeKey = student => 'apartmender.practice-notice.' + student;

// Both a verified generation advance and a definitive rejection invalidate
// earlier progress. A storage event reaches tabs without BroadcastChannel.
export function notifyCutoff(channel, student, through, status) {
  if (!Number.isSafeInteger(through) || through < 1) return;
  sendNotice(channel,student,{revokedThrough:through,status});
}

function sendNotice(channel, student, notice) {
  try { channel?.postMessage(notice); } catch {}
  try {
    const key = noticeKey(student);
    localStorage.setItem(key,JSON.stringify(notice));
    localStorage.removeItem(key);
  } catch { /* No persistent storage is required for channel delivery. */ }
}

export function watchPracticeTabs(channel, student, receive) {
  channel?.addEventListener('message', ({data}) => receive(data));
  window.addEventListener('storage',event=>{
    if (event.key !== noticeKey(student) || !event.newValue) return;
    let notice;
    try { notice = JSON.parse(event.newValue); } catch { return; }
    receive(notice);
  });
}

// Cached listeners clear every queue on hard_revoked. Only the uploader
// knows which generation was refused, so peers receive a non-destructive block.
export function notifyPracticeTabs(channel, student, status, generation) {
  if (!blocksPracticeTabs(status)) return;
  if (revokesPractice(status) && Number.isSafeInteger(generation)) {
    notifyCutoff(channel,student,generation,'account_denied');
    return;
  }
  sendNotice(channel,student,{status:revokesPractice(status) ? 'account_denied' : status});
}

async function erase({recorders, student, through, scope}) {
  const recallRemoved = clearRecall(student, through);
  // A generation advance by itself never authorizes deleting a queue.
  if (scope === 'recall') return recallRemoved;
  const summaryRemoved = typeof window === 'undefined' || clearSummary(safeLocalStorage(),student);
  const removed = clearAttempts(student, through);
  const cachedRemoved = clearCachedAttempts(student,through);
  const materialRemoved = clearMaterial(student, through);
  const results = await Promise.allSettled(recorders.map(recorder => recorder.clear(through)));
  return recallRemoved && summaryRemoved && cachedRemoved && removed && materialRemoved && results.every(result => result.status === 'fulfilled');
}

// A separate key per cutoff prevents a stale tab from lowering a pending
// cleanup. Keep metadata-only cleanup distinct from a rejected upload.
const pendingPrefix = 'apartmender.practice-cleanup.';
const retries = new Map();

function cleanupStores() {
  const stores = [safeLocalStorage()];
  try { stores.push(window.sessionStorage); } catch {}
  return stores.filter(Boolean);
}

async function cleanThrough(request) {
  const {student, through, scope} = request;
  const key = pendingPrefix + student + ':' + through + ':' + scope;
  // The marker contains no practice data. Durable storage covers tab closure,
  // session storage covers sign-out when local storage is unavailable.
  for (const storage of cleanupStores()) {
    try { storage.setItem(key,'1'); break; } catch {}
  }
  for (let attempt = 0; attempt < 2; attempt++) {
    if (!await erase(request)) continue;
    if (retries.has(key)) clearTimeout(retries.get(key));
    retries.delete(key);
    for (const storage of cleanupStores()) {
      try { storage.removeItem(key); } catch {}
    }
    return true;
  }
  if (!retries.has(key) && typeof window !== 'undefined' && window.setTimeout) {
    retries.set(key, window.setTimeout(() => {
      retries.delete(key);
      void cleanThrough(request);
    },5000));
  }
  return false;
}

export function durableCleanupRecorders(userId) {
  return [userId, scopedPartition(userId)].map(partitionKey => ({
    clear: through => createSessionRecorder({
      userId, partitionKey, journal:createSessionJournal(window.indexedDB),
    }).clear(through),
  }));
}

export async function resumePracticeCleanup(createRecorders) {
  const keys = new Set();
  for (const storage of cleanupStores()) {
    try { for (const key of Object.keys(storage)) keys.add(key); } catch {}
  }
  for (const key of keys) {
    if (!key.startsWith(pendingPrefix)) continue;
    const [student, value, scope] = key.slice(pendingPrefix.length).split(':');
    const through = Number(value);
    if (!student || !Number.isSafeInteger(through) || through < 1) continue;
    if (scope !== 'upload' && scope !== 'recall') continue;
    const recorders = scope === 'upload' ? createRecorders(student) : [];
    await cleanThrough({student, through, scope, recorders});
  }
}

// A permission error cannot establish whether a later generation was revoked.
// Keep the blocked page alive when deletion fails, even without storage.
export async function clearRevokedPractice(student, generation, recorders, browserData, hasVolatileWork) {
  // The earlier cached entry still uses this positional signature.
  return studentRevocation({student,recorders,browserData,hasVolatileWork}).clear(generation);
}

const denied = access => ['account_denied','unauthenticated'].includes(access.outcome);

async function signOutDeniedStudent(student, browserData, hasVolatileWork, cleaned) {
  const session = await browserData.sessionIdentity();
  if (session.outcome === 'auth_unavailable') return 'retry';
  if (session.userId !== student) return;
  // Keep the blocked tab alive if recovery cannot be checked. Navigating
  // would destroy any newer rating that only fits in memory.
  let access = await browserData.readPracticeGeneration(student);
  if (access.outcome === 'practice_unavailable') access = await browserData.readPracticeGeneration(student);
  if (!denied(access)) return access.outcome === 'generation_loaded' ? undefined : 'retry';
  const current = await browserData.sessionIdentity();
  if (current.outcome === 'auth_unavailable') return 'retry';
  if (current.userId !== student) return;
  if (hasVolatileWork()) return;
  if ((await browserData.signOut())?.outcome === 'logout_failed') return 'retry';
  if (cleaned) window.location.replace(new URL('../', import.meta.url).href);
}

export function peerDenial(notice) {
  return notice?.status === 'account_denied' && Number.isSafeInteger(notice.revokedThrough) && notice.revokedThrough > 0;
}

export function studentRevocation({student, recorders, browserData, hasVolatileWork = () => hasMemoryAttempts(student) || cachedPending(student)}) {
  const pendingSignOut = new Map();
  async function finishSignOut(through, cleaned) {
    const result = await signOutDeniedStudent(student, browserData, hasVolatileWork, cleaned);
    if (result === 'retry') {
      pendingSignOut.set(through,cleaned);
      globalThis.addEventListener?.('online', () => void verifyPeer(through), {once:true});
    } else pendingSignOut.delete(through);
    return result;
  }
  async function clear(through) {
    const cleaned = !Number.isSafeInteger(through) || through < 1 ||
      await cleanThrough({student,through,scope:'upload',recorders});
    return finishSignOut(through,cleaned);
  }
  // A bare legacy notice only hides the UI. With a cutoff, recheck access
  // before removing local work, never extending the rejected generation.
  let verifiedThrough = 0;
  const checking = new Map();
  async function verifyPeer(through) {
    if (!pendingSignOut.has(through) && (!Number.isSafeInteger(through) || through <= verifiedThrough)) return;
    if (checking.has(through)) return checking.get(through);
    const verification = checkPeer(through).finally(() => checking.delete(through));
    checking.set(through,verification);
    return verification;
  }
  async function checkPeer(through) {
    if (pendingSignOut.has(through)) {
      if (await finishSignOut(through,pendingSignOut.get(through)) !== 'retry' && Number.isSafeInteger(through)) {
        verifiedThrough = Math.max(verifiedThrough,through);
      }
      return;
    }
    const session = await browserData.sessionIdentity();
    const retry = () => globalThis.addEventListener?.('online', () => void verifyPeer(through), {once:true});
    if (session.outcome === 'auth_unavailable') return retry();
    if (session.userId !== student) return;
    const access = await browserData.readPracticeGeneration(student);
    if (access.outcome === 'generation_loaded') {
      const obsolete = Math.min(through, access.credentialGeneration - 1);
      if (obsolete > 0) await clear(obsolete);
    } else if (denied(access)) {
      await clear(through);
    } else return retry();
    if (!pendingSignOut.has(through)) verifiedThrough = Math.max(verifiedThrough,through);
  }
  async function clearExpiredRecall(through) {
    await cleanThrough({student,through,scope:'recall'});
  }
  return {clear, verifyPeer, clearExpiredRecall};
}
