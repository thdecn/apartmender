import { clearAttempts } from './coordination/attempts.js';

export const revokesPractice = status => status === 'hard_revoked' || status === 'missing_identity';

export function practiceChannel(student) {
  try { return new BroadcastChannel('apartmender-practice-access:' + student); }
  catch { return null; }
}

// Broadcast only the generation that received a definitive rejection. An
// older suspended page can wake after the same account has been recovered.
export function revocationHandler(student, browserData, recorders, hide, currentGeneration = () => null) {
  let clearedThrough = 0;
  return async generation => {
    if (!Number.isSafeInteger(generation) || generation <= clearedThrough) return;
    clearedThrough = generation;
    clearAttempts(student, generation);
    const recovered = () => currentGeneration() > generation;
    if (!recovered()) hide();
    await Promise.allSettled(recorders.map(recorder => recorder.clear(generation)));
    if (recovered()) return;
    const identity = await browserData.sessionIdentity();
    if (identity.userId !== student) return;
    const current = await browserData.readPracticeGeneration(student);
    if (current.credentialGeneration > generation || recovered()) return;
    if ((await browserData.sessionIdentity()).userId !== student) return;
    await browserData.signOut();
    window.location.replace(new URL('../', import.meta.url).href);
  };
}
