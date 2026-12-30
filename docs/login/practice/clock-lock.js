// The foreground lock is a notification, never permission to start counting.
// Pin the focus order before notifying. A slow worker may receive an older
// command after the more recent tab has already requested the clock.
const name = 'apartmender-clock';
const ticket = name + ':ticket:';

export function clockRequest(locks, {start, pause, done}) {
  let requested = false;
  let latest, unpin;
  let closed = false;
  done.then(() => {
    closed = true;
    unpin?.();
  });
  return revision => {
    latest = revision;
    const lost = () => { if (latest === revision) pause(revision); };
    locks.request(name + ':order', async () => {
      if (closed || latest !== revision) return;
      if (revision > 0) {
        const {held} = await locks.query();
        if (closed || latest !== revision) return;
        if (held.some(lock => lock.name.startsWith(ticket) && Number(lock.name.slice(ticket.length)) > revision)) {
          lost();
          return;
        }
        unpin?.();
        const pinned = new Promise(resolve => { unpin = resolve; });
        locks.request(ticket + revision, {mode:'shared'}, () => pinned).catch(lost);
      }
      locks.request(name + ':foreground', {steal:true}, () => {
        if (!requested) {
          requested = true;
          // Keep this non-stealable lock through the durable checkpoint.
          locks.request(name, () => {
            start();
            return done;
          }).catch(() => pause(latest));
        }
        return done;
      }).catch(lost);
    }).catch(lost);
  };
}
