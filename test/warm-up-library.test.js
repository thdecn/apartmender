import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { SLOW_ACTIVITIES, TECHNICAL_CATEGORIES, WARM_UP_ACTIVITIES, getWarmUpActivity,
  warmUpLaunch } from "../docs/warm-up/library.js";

const bounds = (item) => [item.firstMeasure, item.lastMeasure, item.landingMeasure];
test("Warm Up has exactly the agreed nine written-measure passages and four ordered categories", () => {
  assert.equal(WARM_UP_ACTIVITIES.length, 9);
  assert.equal(new Set(WARM_UP_ACTIVITIES.map((item) => item.id)).size, 9);
  assert.deepEqual(SLOW_ACTIVITIES.map(bounds), [[1, 11, 12], [12, 25, 26], [26, 34, null]]);
  assert.deepEqual(TECHNICAL_CATEGORIES.map((c) => c.label), ["Alberti Bass", "Trills", "Scales", "Arpeggios"]);
  assert.deepEqual(TECHNICAL_CATEGORIES.map((c) => c.activities.map(bounds)),
    [[[1, 4, 5], [22, 25, 26]], [[13, 17, 18]], [[5, 10, 11]], [[11, 11, 12], [18, 20, 21]]]);
});

test("chronological technical measures match the accepted 23-card public map, never export positions", () => {
  const map = JSON.parse(readFileSync(new URL("../docs/warm-up/mozart-k545-1-allegro/measure-map.json", import.meta.url)));
  const technical = TECHNICAL_CATEGORIES.flatMap((category) => category.activities);
  const measures = [...new Set(technical.flatMap((item) => item.measures))].sort((a, b) => a - b);
  assert.deepEqual(measures, map.cards.map((card) => card.measure));
  for (const item of technical) {
    assert.equal(item.measures.length, item.lastMeasure - item.firstMeasure + 1);
    assert.equal(map.cards.find((card) => card.measure === item.lastMeasure).landingMeasure, item.landingMeasure);
    assert.ok(!item.measures.includes(item.landingMeasure));
  }
  const bach = JSON.parse(readFileSync(new URL("../docs/pieces.json", import.meta.url)))
    .find((piece) => piece.id === SLOW_ACTIVITIES[0].pieceSlug);
  assert.ok(bach);
  assert.equal(SLOW_ACTIVITIES[2].measures.at(-1), 34);
  assert.match(SLOW_ACTIVITIES[2].sectionLabel, /whole final bar 34/);
});

test("both origins use the same immutable activities and reject unknown IDs, bounds and redirects", () => {
  for (const item of WARM_UP_ACTIVITIES) {
    for (const origin of ["public", "student"]) {
      assert.deepEqual(warmUpLaunch(item.id, origin), { activityId: item.id, origin });
      assert.equal(getWarmUpActivity(item.id), item);
    }
    assert.throws(() => item.measures.push(99), TypeError);
    assert.throws(() => { item.firstMeasure = 0; }, TypeError);
  }
  for (const invalid of [null, undefined, "", "__proto__", "toString", 0, "mozart-k545-scales-0-99", "https://example.com/"]) {
    assert.throws(() => warmUpLaunch(invalid, "public"), RangeError);
  }
  for (const invalid of [null, undefined, "Student", "../login/", "https://example.com/"]) {
    assert.throws(() => warmUpLaunch(SLOW_ACTIVITIES[0].id, invalid), RangeError);
  }
  assert.throws(() => WARM_UP_ACTIVITIES.pop(), TypeError);
});

test("display viewports bind all 23 unchanged PNGs and remain inside their native dimensions", () => {
  const base = new URL("../docs/warm-up/mozart-k545-1-allegro/", import.meta.url);
  const map = JSON.parse(readFileSync(new URL("measure-map.json", base)));
  const display = JSON.parse(readFileSync(new URL("display-bounds.json", base)));
  assert.equal(display.formatVersion, 1);
  assert.equal(display.piece, map.piece);
  assert.deepEqual(display.cards.map((card) => card.measure), map.cards.map((card) => card.measure));
  for (const [index, view] of display.cards.entries()) {
    assert.equal(view.sha256, map.cards[index].sha256);
    const [x, y, width, height] = view.box;
    assert.ok([view.width, view.height, x, y, width, height].every(Number.isInteger));
    assert.ok(x >= 0 && y >= 0 && width > 0 && height > 0);
    assert.ok(x + width <= view.width && y + height <= view.height);
  }
});
