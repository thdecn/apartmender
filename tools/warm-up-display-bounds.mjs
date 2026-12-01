// Derive a padded ink viewport from unchanged approved PNGs; never edits images.
import { readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { chromium } from "@playwright/test";

const base = new URL("../docs/warm-up/mozart-k545-1-allegro/", import.meta.url);
const map = JSON.parse(await readFile(new URL("measure-map.json", base), "utf8"));
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  const cards = [];
  for (const card of map.cards) {
    const bytes = await readFile(new URL(card.image, base));
    assert.equal(createHash("sha256").update(bytes).digest("hex"), card.sha256);
    const dimensions = await page.evaluate(async (data) => {
      const image = new Image();
      image.src = data;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = image.naturalWidth; canvas.height = image.naturalHeight;
      const context = canvas.getContext("2d", { willReadFrequently: true });
      context.fillStyle = "white"; context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0);
      const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
      let left = canvas.width, top = canvas.height, right = -1, bottom = -1;
      for (let y = 0; y < canvas.height; y++) {
        for (let x = 0; x < canvas.width; x++) {
          const i = (y * canvas.width + x) * 4;
          // Same white-paper ink threshold as the retained preview workflow.
          if (255 - (0.299 * pixels[i] + 0.587 * pixels[i + 1] + 0.114 * pixels[i + 2]) <= 14) continue;
          left = Math.min(left, x); top = Math.min(top, y);
          right = Math.max(right, x); bottom = Math.max(bottom, y);
        }
      }
      if (right < left) throw new Error("Empty notation card");
      left = Math.max(0, left - 24); top = Math.max(0, top - 24);
      right = Math.min(canvas.width, right + 25); bottom = Math.min(canvas.height, bottom + 25);
      return { width: canvas.width, height: canvas.height, box: [left, top, right - left, bottom - top] };
    }, `data:image/png;base64,${bytes.toString("base64")}`);
    cards.push({ measure: card.measure, sha256: card.sha256, ...dimensions });
  }
  const result = JSON.stringify({ formatVersion: 1, piece: map.piece, cards }, null, 2) + "\n";
  const output = new URL("display-bounds.json", base);
  if (process.argv.includes("--check")) assert.equal(await readFile(output, "utf8"), result);
  else await writeFile(output, result);
  process.stdout.write(JSON.stringify({ cards: cards.length, mode: process.argv.includes("--check") ? "check" : "write", result: "passed" }) + "\n");
} finally { await browser.close(); }
