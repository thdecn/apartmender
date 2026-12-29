import { clearAttempts } from './coordination/attempts.js';

// A definitive revocation supersedes earlier transient access failures. Clear
// only the original Student's journals, even after an account switch.
export function revocationHandler(student, browserData, recorders, hide) {
  let revoked = false;
  return async () => {
    if (revoked) return;
    revoked = true;
    clearAttempts(student);
    hide();
    await Promise.allSettled(recorders.map(recorder => recorder.clear()));
    const identity = await browserData.sessionIdentity();
    if (identity.userId !== student) return;
    await browserData.signOut();
    window.location.replace(new URL('../', import.meta.url).href);
  };
}
