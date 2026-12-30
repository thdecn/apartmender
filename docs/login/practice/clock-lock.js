// The foreground lock is a notification, never permission to start counting.
// Stealing it rejects the old request. The non-stealable clock remains held
// until the former owner has drained its writes, even during rapid switches.
export function claimClock(locks, start, pause, done) {
  const name = 'apartmender-clock';
  locks.request(name + ':foreground', {steal:true}, () => {
    locks.request(name, () => {
      start();
      return done;
    }).catch(pause);
    return done;
  }).catch(pause);
}
