import { clearRecall } from './recall-journal.js';
import { clearAttempts, hasMemoryAttempts } from './coordination/attempts.js?recall=1';

export const revokesPractice = status => status === 'hard_revoked' || status === 'missing_identity';
// A 401 is local to the tab and must not stop another authenticated tab.
export const blocksPracticeTabs = status => revokesPractice(status) ||
  ['account_denied','disabled','password_change_required'].includes(status);

// A cached listener can erase every generation on hard_revoked. Only the
// uploading tab knows the cutoff. Peers must just stop practice.
const noticeKey = student => 'apartmender:practice-block:' + student;
export function notifyPracticeTabs(channel, student, status) {
  if (!blocksPracticeTabs(status)) return;
  const notice = {status:revokesPractice(status) ? 'account_denied' : status};
  try { channel?.postMessage(notice); } catch { /* Storage can still work. */ }
  try {
    localStorage.setItem(noticeKey(student),JSON.stringify(notice));
    localStorage.removeItem(noticeKey(student));
  } catch { /* Local access blocking remains in force. */ }
}

export function watchPracticeTabs(channel, student, block) {
  function receive(data) {
    if (blocksPracticeTabs(data?.status)) block(data.status);
  }
  channel?.addEventListener('message', event => receive(event.data));
  window.addEventListener('storage',event=>{
    if (event.key !== noticeKey(student) || !event.newValue) return;
    let notice;
    try { notice = JSON.parse(event.newValue); } catch { return; }
    receive(notice);
  });
}

async function erase(recorders, student, through) {
  const removed = clearAttempts(student, through);
  const cleared = clearRecall(student, through);
  const results = await Promise.allSettled(recorders.map(recorder => recorder.clear(through)));
  return removed && cleared && results.every(result => result.status === 'fulfilled');
}

// Called only for a definitive ingestion response. A permission error
// cannot establish whether a later generation was also revoked.
export async function clearRevokedPractice(student, generation, recorders, browserData, hasVolatileWork = () => hasMemoryAttempts(student)) {
  if (Number.isSafeInteger(generation) && generation > 0) {
    if (!await erase(recorders, student, generation) && !await erase(recorders, student, generation)) {
      // A storage failure can be temporary. Preserve this exact cutoff on retry.
      const retry = () => { void erase(recorders, student, generation); };
      window.addEventListener('focus',retry,{once:true});
      window.addEventListener('online',retry,{once:true});
    }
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
