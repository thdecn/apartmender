export function withinCutoff(key, prefix, through) {
  if (!key.startsWith(prefix)) return false;
  const generation = Number(key.slice(prefix.length).split(':',1)[0]);
  return Number.isSafeInteger(generation) && generation > 0 && generation <= through;
}
