export async function readUntilCancelled(signal, read) {
  if (!signal) return read();
  const cancelled = {outcome:'cancelled'};
  if (signal.aborted) return cancelled;
  let cancel;
  const departure = new Promise(resolve => { cancel = () => resolve(cancelled); });
  signal.addEventListener('abort',cancel,{once:true});
  try {
    return await Promise.race([read(),departure]);
  } finally { signal.removeEventListener('abort',cancel); }
}
