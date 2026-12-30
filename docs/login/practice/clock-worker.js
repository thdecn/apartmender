import { claimClock } from './clock-lock.js';

// A restricted window may have no lock manager. Join the same clock from
// the worker if possible. Otherwise serialize memory-only tabs here.
let previous = Promise.resolve();
let latest;
self.onconnect = ({ports:[port]}) => {
  let release;
  const done = new Promise(resolve => { release = resolve; });
  const start = () => port.postMessage('start');
  const pause = () => port.postMessage('pause');
  port.onmessage = release;
  port.addEventListener('close', release);
  if (navigator.locks?.request) {
    claimClock(navigator.locks, start, pause, done);
    return;
  }
  latest?.();
  latest = pause;
  previous = previous.then(() => {
    if (latest === pause) start();
    return done;
  });
  done.then(() => { if (latest === pause) latest = undefined; });
};
