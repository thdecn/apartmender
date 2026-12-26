import { cardView, fitInk } from "./card-viewport.js";

function fitNotation(image, frame, view) {
  const fit = () => fitInk(frame, image, view);
  const observer = new ResizeObserver(fit);
  observer.observe(frame);
  fit();
  return () => {
    observer.disconnect();
    for (const key of ['width','height','left','top']) image.style.removeProperty(key);
  };
}

// Display the decoded elements themselves. A second request could fail offline.
async function prepareRedCards(piece) {
  const response = await fetch(new URL("./warm-up/mozart-k545-1-allegro/display-bounds.json", import.meta.url));
  if (!response.ok) throw new Error("Missing red card bounds");
  const display = await response.json();
  if (display.formatVersion !== 1 || display.piece !== "mozart-k545-1-allegro") throw new Error("Invalid score map");
  return Promise.all(piece.passageCards.map(async (file, index) => {
    const asset = piece.cardAssets[piece.cards.indexOf(file)];
    const view = cardView(display, {measure: Number(file.match(/-m(\d+)/)[1]), sha256: asset.sha256});
    const image = new Image();
    image.id = "card-image";
    image.draggable = false;
    image.alt = piece.label + " card " + (index + 1);
    image.src = new URL(`./cards/${piece.id}/${file}`, import.meta.url).href;
    await image.decode();
    if (image.naturalWidth !== view.width || image.naturalHeight !== view.height) throw new Error("Wrong image size");
    return {image, fit: frame => fitNotation(image, frame, view)};
  }));
}

export const redSegments = {
  title: "Red Segments Coordination",
  cardDurationMs: 120_000,
  prepare: prepareRedCards,
  unavailable: "Red cards unavailable. Reconnect and try again.",
};
