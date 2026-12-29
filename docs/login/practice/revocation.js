import { clearAttempts } from './coordination/attempts.js';

export const revokesPractice = status => status === 'hard_revoked' || status === 'missing_identity';

export function practiceChannel(student) {
  try { return new BroadcastChannel('apartmender-practice-access:' + student); }
  catch { return null; }
}

async function erase(recorders, student, through) {
  const removed = clearAttempts(student, through);
  const results = await Promise.allSettled(recorders.map(recorder => recorder.clear(through)));
  return removed && results.every(result => result.status === 'fulfilled');
}

// Old tabs erase every partition on hard_revoked. Give those tabs a
// non-destructive access block and let updated peers apply the precise cutoff.
export function revocationHandler(student, browserData, recorders, hide, currentGeneration = () => null, channel) {

  const pending = new Map();
  async function handle(generation, fromPeer) {
    const known = Number.isSafeInteger(generation) && generation > 0;
    const sameAccount = async () => (await browserData.sessionIdentity()).userId === student;
    const signedIn = await sameAccount();
    const access = signedIn ? await browserData.readPracticeGeneration(student) : {};
    const current = access.credentialGeneration;
    // Ingestion checks the account before validating the queued event. An old
    // event alone cannot establish that the account has since recovered.
    const recovered = () => known && current > generation;
    if (!recovered()) hide();
    const denied = revokesPractice(access.outcome) || access.outcome === 'account_denied';
    const through = current ? current - 1 : Math.max(known ? generation : 0, denied ? currentGeneration() ?? 0 : 0);
    if (!fromPeer && !recovered()) {
      try { channel?.postMessage({status:'account_denied', revokedThrough:through}); }
      catch { /* Local erasure still applies. */ }
    }
    if (through > 0) {
      if (!await erase(recorders, student, through)) await erase(recorders, student, through);
    }
    if (!signedIn || current || !await sameAccount()) return;
    await browserData.signOut();
    window.location.replace(new URL('../', import.meta.url).href);
  }
  function revoke(generation, fromPeer = false) {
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
