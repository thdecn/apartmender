// The foreground lock is a notification, never permission to start counting.
// Each focus renews only that notification. The non-stealable clock remains
// held until the former owner has drained its writes.
export function clockRequest(locks, start, pause, done) {
  const name = 'apartmender-clock';
  let requested = false;
  let latest;
  return revision => {
    latest = revision;
    locks.request(name + ':foreground', {steal:true}, () => {
      if (!requested) {
        requested = true;
        locks.request(name, () => {
          start();
          return done;
        }).catch(() => pause(latest));
      }
      return done;
    }).catch(() => { if (latest === revision) pause(revision); });
  };
}
