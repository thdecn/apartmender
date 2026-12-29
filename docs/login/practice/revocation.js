import { clearAttempts } from './coordination/attempts.js';

async function erase(recorders, student, through) {
  const removed = clearAttempts(student, through);
  const results = await Promise.allSettled(recorders.map(recorder => recorder.clear(through)));
  return removed && results.every(result => result.status === 'fulfilled');
}

// Called only for a definitive ingestion response. A permission error
// cannot establish whether a later generation was also revoked.
export async function clearRevokedPractice(student, generation, recorders, browserData) {
  if (Number.isSafeInteger(generation) && generation > 0) {
    if (!await erase(recorders, student, generation)) await erase(recorders, student, generation);
  }
  const sameStudent = async () => (await browserData.sessionIdentity()).userId === student;
  if (!await sameStudent()) return;
  const access = await browserData.readPracticeGeneration(student);
  if (access.outcome === 'generation_loaded' || !await sameStudent()) return;
  await browserData.signOut();
  window.location.replace(new URL('../', import.meta.url).href);
}
