export function cardView(display, card) {
  const views = display.cards.filter((entry) => entry.measure === card.measure);
  const view = views[0];
  if (views.length !== 1 || view.sha256 !== card.sha256 || !Array.isArray(view.box)
      || view.box.length !== 4 || ![view.width, view.height, ...view.box].every(Number.isInteger)
      || view.box[0] < 0 || view.box[1] < 0 || view.box[2] <= 0 || view.box[3] <= 0
      || view.box[0] + view.box[2] > view.width || view.box[1] + view.box[3] > view.height) {
    throw new Error("Invalid score viewport");
  }
  return view;
}

// Warm Up has an inner clipping viewport. Practice uses the frame itself.
export function fitInk(frame, image, view, viewport) {
  const [x, y, width, height] = view.box;
  const scale = Math.min((frame.clientWidth - 16) / width, (frame.clientHeight - 16) / height);
  if (scale <= 0) return;
  const left = (frame.clientWidth - width * scale) / 2;
  const top = (frame.clientHeight - height * scale) / 2;
  if (viewport) Object.assign(viewport.style, {
    width: width * scale + "px", height: height * scale + "px", left: left + "px", top: top + "px",
  });
  Object.assign(image.style, {
    width: view.width * scale + "px", height: view.height * scale + "px",
    left: ((viewport ? 0 : left) - x * scale) + "px", top: ((viewport ? 0 : top) - y * scale) + "px",
  });
}
