import { availableLocks, clockRequest } from './clock-lock.js';

// On browsers with no lock manager, the SharedWorker waits for explicit
// release from the current port before granting the most recent request.
let owner, waiting;
function sharedRequest({start, pause, done}) {
  const client = {
    grant() { owner = client; start(); },
    pause() { pause(client.revision); },
  };
  done.then(() => {
    if (waiting === client) waiting = undefined;
    if (owner !== client) return;
    owner = undefined;
    const next = waiting;
    waiting = undefined;
    next?.grant();
  });
  return revision => {
    if (Math.max(owner?.revision.order ?? 0, waiting?.revision.order ?? 0) > revision.order
        || (owner === client && waiting?.revision.order === revision.order)) {
      pause(revision);
      return;
    }
    client.revision = revision;
    if (waiting && waiting !== client) waiting.pause();
    waiting = undefined;
    if (owner === client) return;
    if (!owner) client.grant();
    else {
      waiting = client;
      owner.pause();
    }
  };
}

// A restricted window may have no lock manager. Join the same clock from
// the worker if possible. Wait for the window to confirm after startup.
async function connect(port) {
  let release;
  const done = new Promise(resolve => { release = resolve; });
  const start = () => port.postMessage('start');
  const pause = revision => port.postMessage({pause:revision.id});
  const locks = await availableLocks();
  if (!locks && port === self) {
    port.postMessage('unavailable');
    return;
  }
  const callbacks = {start, pause, done};
  const claim = locks
    ? clockRequest(locks, callbacks)
    : sharedRequest(callbacks);
  port.onmessage = ({data}) => data === 'released' ? release() : claim(data);
  port.addEventListener('close', release);
  port.postMessage('ready');
}
if ('onconnect' in self) self.onconnect = ({ports:[port]}) => connect(port);
else connect(self);
