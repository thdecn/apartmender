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

function ticketName({order, sequence, id}, renewal) {
  return ticket + [order,sequence,renewal ? 'renew' : 'start',id].join(':');
}

function newerTicket(key, revision, renewal, worker) {
  const [stamp, sequence, kind] = key.slice(ticket.length).split(':');
  if (Number(stamp) !== revision.order) return Number(stamp) > revision.order;
  if (Number(sequence) !== revision.sequence) return Number(sequence) > revision.sequence;
  // With storage blocked and indistinguishable timestamps, prefer the
  // pending transfer over a late renewal, and a renewal over a cold worker.
  return renewal || (worker && kind === 'renew');
}

export function clockRequest(locks, {start, pause, done, unavailable, worker = false}) {
  let clockRequested = false;
  let latest, unpin, pinnedTicket;
  let closed = false;
  done.then(() => {
    closed = true;
    unpin?.();
  });
  return revision => {
    latest = revision;
    const current = () => !closed && latest === revision;
    const failed = () => { if (current()) unavailable(); };
    async function requestTurn() {
      if (!current()) return;
      const {held} = await locks.query();
      if (!current()) return;
      const superseded = held.some(lock => lock.name.startsWith(ticket) &&
        lock.name !== pinnedTicket && newerTicket(lock.name, revision, clockRequested, worker));
      if (superseded) {
        pause(revision);
        return;
      }
      unpin?.();
      const pinned = new Promise(resolve => { unpin = resolve; });
      pinnedTicket = ticketName(revision, clockRequested);
      let granted = false;
      locks.request(pinnedTicket, () => pinned).catch(failed);
      locks.request(name + ':foreground', {steal:true}, () => {
        granted = true;
        if (!clockRequested) {
          clockRequested = true;
          // Keep this non-stealable lock through the durable checkpoint.
          locks.request(name, () => {
            if (!closed) start();
            return done;
          }).catch(() => { if (!closed) unavailable(); });
        }
        return done;
      }).catch(() => {
        if (!current()) return;
        // Stealing rejects the former holder only after grant. A denial
        // before grant means the API itself cannot coordinate this visit.
        if (granted) pause(revision);
        else unavailable();
      });
    }
    try { locks.request(name + ':order', requestTurn).catch(failed); }
    catch { failed(); }
  };
}
