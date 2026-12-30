import { claimClock } from './clock-lock.js';

// A restricted window may have no lock manager. Join the same clock from
// the worker if possible. Otherwise serialize memory-only tabs here.
let previous = Promise.resolve();
let latest;
function claim(port) {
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
  if (port === self) return pause();
  latest?.();
  latest = pause;
  previous = previous.then(() => {
    if (latest === pause) start();
    return done;
  });
  done.then(() => { if (latest === pause) latest = undefined; });
}

// Loading a worker can take longer than a switch to another tab. Only a
// still-current foreground request may take the clock once the worker loads.
function connect(port) {
  port.onmessage = ({data}) => { if (data === 'claim') claim(port); };
  port.postMessage('ready');
}
if ('onconnect' in self) self.onconnect = ({ports:[port]}) => connect(port);
else connect(self);
