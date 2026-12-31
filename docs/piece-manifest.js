// Canonical input for the browser and static catalog version check.
export function pieceManifest(piece) {
  return JSON.stringify({id:piece.id, label:piece.label,
    cards:piece.cards.map((name,i) => [name, piece.cardAssets[i].sha256])});
}
