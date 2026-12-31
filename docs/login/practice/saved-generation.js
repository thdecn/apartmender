function withinCutoff(key, prefix, through) {
  if (!key.startsWith(prefix)) return false;
  const generation = Number(key.slice(prefix.length).split(':',1)[0]);
  return Number.isSafeInteger(generation) && generation > 0 && generation <= through;
}

export function clearGenerations(keys, prefix, through, remove) {
  let cleared = true;
  for (const key of keys) {
    if (!withinCutoff(key,prefix,through)) continue;
    try { if (remove(key) === false) cleared = false; }
    catch { cleared = false; }
  }
  return cleared;
}
