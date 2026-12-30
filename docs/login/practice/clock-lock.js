// The foreground lock is a notification, never permission to start counting.
// Pin the focus order before notifying. A slow worker may receive an older
// command after the more recent tab has already requested the clock.
const name = 'apartmender-clock';
const ticket = name + ':ticket:';

// Some privacy modes expose the API but reject its operations.
export async function availableLocks() {
  try {
    const locks = navigator.locks;
    if (!locks?.query || !locks.request) return null;
    await locks.query();
    await locks.request(name + ':probe', {mode:'shared'}, () => {});
    return locks;
  } catch { return null; }
}

export function clockRequest(locks, {start, pause, done, worker = false}) {
  let requested = false;
  let latest, unpin, pinnedTicket;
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
      const {held} = await locks.query();
      if (closed || latest !== revision) return;
      // A delayed renewal cannot overtake a pending transfer in the
      // same tick. A cold worker also defers to a renewed foreground.
      const superseded = held.some(lock => {
        if (!lock.name.startsWith(ticket) || lock.name === pinnedTicket) return false;
        const [stamp, kind] = lock.name.slice(ticket.length).split(':');
        const order = Number(stamp);
        const deferTie = requested || (worker && kind === 'renew');
        return order > revision.order || (deferTie && order === revision.order);
      });
      if (superseded) {
        lost();
        return;
      }
      unpin?.();
      const pinned = new Promise(resolve => { unpin = resolve; });
      pinnedTicket = ticket + revision.order + (requested ? ':renew:' : ':start:') + revision.id;
      locks.request(pinnedTicket, () => pinned).catch(lost);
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
