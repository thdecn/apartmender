import { clearMaterial } from './material-storage.js';
import { clearAttempts, hasMemoryAttempts } from './coordination/attempts.js';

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

async function erase(recorders, student, through) {
  const removed = clearAttempts(student, through);
  const materialRemoved = clearMaterial(student, through);
  const results = await Promise.allSettled(recorders.map(recorder => recorder.clear(through)));
  return removed && materialRemoved && results.every(result => result.status === 'fulfilled');
}

// Called only for a definitive ingestion response. A permission error
// cannot establish whether a later generation was also revoked.
export async function clearRevokedPractice(student, generation, recorders, browserData, hasVolatileWork = () => hasMemoryAttempts(student)) {
  if (Number.isSafeInteger(generation) && generation > 0) {
    if (!await erase(recorders, student, generation)) await erase(recorders, student, generation);
  }
  const sameStudent = async () => (await browserData.sessionIdentity()).userId === student;
  if (!await sameStudent()) return;
  // Keep the blocked tab alive if recovery cannot be checked. Navigating
  // would destroy any newer rating that only fits in memory.
  let access = await browserData.readPracticeGeneration(student);
  if (access.outcome === 'practice_unavailable') access = await browserData.readPracticeGeneration(student);
  if (!['account_denied','unauthenticated'].includes(access.outcome) || !await sameStudent()) return;
  if (hasVolatileWork()) return;
  await browserData.signOut();
  window.location.replace(new URL('../', import.meta.url).href);
}
