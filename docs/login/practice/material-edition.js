// Verify the entire pinned edition before allowing a timed visit. Display the
// checked bytes directly so a second fetch cannot substitute a different card.
async function hash(bytes) {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return Array.from(digest, n => n.toString(16).padStart(2,'0')).join('');
}

export async function materialEdition(piece, signal) {
  const manifest = JSON.stringify({id:piece.id, label:piece.label,
    cards:piece.cards.map((name,i) => [name, piece.cardAssets[i].sha256])});
  if ('sha256:' + await hash(new TextEncoder().encode(manifest)) !== piece.version) {
    throw Error('Wrong material manifest');
  }
  const cards = new Map();
  await Promise.all(piece.cardAssets.map(async asset => {
    const response = await fetch(new URL('../../' + asset.path, import.meta.url), {signal});
    if (!response.ok) throw Error('Missing card');
    const blob = await response.blob();
    if (await hash(await blob.arrayBuffer()) !== asset.sha256) {
      throw Error('Wrong card edition');
    }
    const image = new Image();
    image.src = URL.createObjectURL(blob);
    try { await image.decode(); }
    finally { URL.revokeObjectURL(image.src); }
    cards.set(asset.path, image);
  }));
  return cards;
}
