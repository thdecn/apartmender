import { availableLocks, clockRequest } from './clock-lock.js';

// A restricted window may still access the profile's lock manager in a
// worker. Never create a second clock authority isolated from normal tabs.
const locks = await availableLocks();
if (!locks) {
  self.postMessage('unavailable');
} else {
  // The window terminates this dedicated worker after its checkpoint.
  const done = new Promise(() => {});
  const start = () => self.postMessage('start');
  const pause = revision => self.postMessage({pause:revision.id});
  const unavailable = () => self.postMessage('unavailable');
  const claim = clockRequest(locks, {start, pause, done, unavailable, worker:true});
  self.onmessage = ({data}) => claim(data);
  self.postMessage('ready');
}
