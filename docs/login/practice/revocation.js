import { clearAttempts } from './coordination/attempts.js';

export const revokesPractice = status => status === 'hard_revoked' || status === 'missing_identity';

export function practiceChannel(student) {
  try { return new BroadcastChannel('apartmender-practice-access:' + student); }
  catch { return null; }
}

async function erase(recorders, student, through) {
  clearAttempts(student, through);
  const results = await Promise.allSettled(recorders.map(recorder => recorder.clear(through)));
  return results.every(result => result.status === 'fulfilled');
}

// Old tabs erase every partition on hard_revoked. Give those tabs a
// non-destructive access block and let updated peers apply the precise cutoff.
export function revocationHandler(student, browserData, recorders, hide, currentGeneration = () => null, channel) {
  let clearedThrough = 0;
  const pending = new Map();
  async function handle(generation, fromPeer) {
    const known = Number.isSafeInteger(generation) && generation > 0;
    if (known && currentGeneration() > generation) return erase(recorders, student, generation);
    if (!known || currentGeneration()) hide();
    const sameAccount = async () => (await browserData.sessionIdentity()).userId === student;
    const signedIn = await sameAccount();
    const current = signedIn ? (await browserData.readPracticeGeneration(student)).credentialGeneration : null;
    // Legacy peers give no cutoff. Never purge the verified current generation.
    const through = known ? generation : current ? current - 1 : currentGeneration();
    const recovered = () => current > through || currentGeneration() > through;
    if (known && !currentGeneration() && !recovered()) hide();
    if (!fromPeer && !recovered()) {
      try { channel?.postMessage({status:'account_denied', revokedThrough:through}); }
      catch { /* Local erasure still applies. */ }
    }
    if (through > 0) {
      const cleared = await erase(recorders, student, through) || await erase(recorders, student, through);
      if (cleared) clearedThrough = Math.max(clearedThrough, through);
    }
    if (!signedIn || recovered() || !await sameAccount()) return;
    await browserData.signOut();
    window.location.replace(new URL('../', import.meta.url).href);
  }
  function revoke(generation, fromPeer = false) {
    if (generation <= clearedThrough) return;
    if (!pending.has(generation)) {
      pending.set(generation, handle(generation,fromPeer).finally(() => pending.delete(generation)));
    }
    return pending.get(generation);
  }
  channel?.addEventListener('message', ({data}) => {
    if (revokesPractice(data?.status)) revoke(data.generation,true);
    else if (data && Object.hasOwn(data,'revokedThrough')) revoke(data.revokedThrough ?? undefined,true);
  });
  return revoke;
}
