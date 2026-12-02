import { test, expect } from "@playwright/test";
import { serveSite } from "./site.js";
import { TECHNICAL_CATEGORIES } from "../docs/warm-up/library.js";

const activities = TECHNICAL_CATEGORIES.flatMap((category) => category.activities);
let site, errors, privateRequests, writes;
test.use({ viewport: { width: 844, height: 390 }, hasTouch: true });
test.beforeEach(async ({ page, context }) => {
  site = await serveSite({ basePath: "/apartmender" });
  errors = []; privateRequests = []; writes = [];
  page.on("pageerror", (error) => errors.push(error.message));
  context.on("request", (request) => {
    if (/supabase|\/auth\/|\/rest\/v1|\/login\//.test(request.url())) privateRequests.push(request.url());
    if (request.method() !== "GET") writes.push(request.url());
  });
  await context.route(/https:\/\/fonts\./, (route) => route.abort());
  const start = new Date("2026-12-01T08:00:00Z");
  await page.clock.install({ time: start });
  await page.clock.pauseAt(new Date(start.getTime() + 1000));
});
test.afterEach(async ({ page }) => {
  try { expect(errors).toEqual([]); expect(privateRequests).toEqual([]); expect(writes).toEqual([]); }
  finally { await page.close(); await site.close(); }
});
async function mount(page, { activity = activities[0], origin = "public", ready = true } = {}) {
  await page.route(site.origin + "/apartmender/technical-test.html**", (route) => route.fulfill({
    contentType: "text/html",
    body: `<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width,initial-scale=1">
      <link rel="stylesheet" href="./styles.css"></head><body><main></main><script type="module">
      import { createTechnicalExercises } from "./warm-up/technical-exercises.js";
      const query = new URL(location.href).searchParams;
      window.events = []; window.make = createTechnicalExercises;
      window.selection = { activityId: query.get("activity"), origin: query.get("origin") };
      const root = document.querySelector("main");
      window.activity = createTechnicalExercises({ root, ...window.selection,
        onHome(origin) { window.events.push(origin); root.textContent = origin + " home"; } });
      </script></body></html>`,
  }));
  await page.goto(site.origin + `/apartmender/technical-test.html?activity=${activity.id}&origin=${origin}`,
    { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("timer", { includeHidden: true })).toHaveText("5:00");
  if (ready) await card(page, activity.firstMeasure);
}
async function card(page, measure) {
  await expect(page.locator("figure")).toHaveAttribute("data-measure", String(measure));
  await expect(page.locator("figure img")).toHaveAttribute("src", new RegExp(`/m${String(measure).padStart(2, "0")}\\.png$`));
  expect(await page.locator("figure img").evaluate((image) => image.complete && image.naturalWidth > 100)).toBe(true);
}
async function swipe(page, forward) {
  const box = await page.locator("figure").boundingBox();
  const start = box.x + box.width * (forward ? 0.75 : 0.25);
  const end = box.x + box.width * (forward ? 0.25 : 0.75);
  await page.mouse.move(start, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(end, box.y + box.height / 2, { steps: 4 });
  await page.mouse.up();
}
async function visibility(page, value) {
  await page.evaluate((state) => {
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => state });
    document.dispatchEvent(new Event("visibilitychange"));
  }, value);
}

for (const origin of ["public", "student"]) {
  for (const activity of activities) {
    test(`${origin}: ${activity.id} shows every chronological card and both bounds without resetting time`, async ({ page }) => {
      await mount(page, { origin, activity });
      await expect(page.getByRole("heading")).toContainText(activity.sectionLabel);
      await expect(page.getByRole("button")).toHaveText(["Home", "‹", "›"]);
      await expect(page.getByRole("button", { name: "Retry card" })).toBeHidden();
      await expect(page.getByRole("button", { name: "Previous measure" })).toBeDisabled();
      await page.clock.runFor(1000);
      await swipe(page, false); await card(page, activity.firstMeasure);
      for (const number of activity.measures.slice(1)) {
        await page.getByRole("button", { name: "Next measure" }).click(); await card(page, number);
      }
      await expect(page.getByRole("button", { name: "Next measure" })).toBeDisabled();
      await swipe(page, true); await card(page, activity.lastMeasure);
      await expect(page.getByRole("timer")).toHaveText("4:59");
      await expect(page.getByRole("heading", { name: "Warm up complete", exact: true })).toHaveCount(0);
      for (const number of activity.measures.slice(0, -1).reverse()) {
        await page.getByRole("button", { name: "Previous measure" }).click(); await card(page, number);
      }
      await expect(page.locator(".counter, .controls, input, audio, canvas, svg")).toHaveCount(0);
      await expect(page.locator("figure img")).toHaveAttribute("alt", /both staves/);
      await expect(page.locator(".warm-up-credit")).toHaveCount(0);
      await page.clock.runFor(299000);
      await expect(page.getByRole("heading", { name: "Warm up complete", exact: true })).toBeFocused();
      await expect(page.getByRole("button")).toHaveText(["Home"]);
      await page.getByRole("button", { name: "Home", exact: true }).click();
      await expect(page.locator("main")).toHaveText(origin + " home");
      expect(await page.evaluate(() => window.events)).toEqual([origin]);
      expect(await page.evaluate(() => [localStorage.length, sessionStorage.length])).toEqual([0, 0]);
    });
  }
  test(`${origin}: reload retains activity/origin identification and resets first card and countdown`, async ({ page }) => {
    const activity = activities[1];
    await mount(page, { activity, origin });
    await page.clock.runFor(60000);
    await page.getByRole("button", { name: "Next measure" }).click(); await card(page, activity.firstMeasure + 1);
    const selection = await page.evaluate(() => window.selection);
    await page.reload(); await card(page, activity.firstMeasure);
    await expect(page.getByRole("timer")).toHaveText("5:00");
    expect(await page.evaluate(() => window.selection)).toEqual(selection);
    await page.getByRole("button", { name: "Home", exact: true }).click();
    await page.clock.runFor(600000);
    await expect(page.locator("main")).toHaveText(origin + " home");
  });
}

test("shared pointer engine supports touch direction and ignores vertical/cancelled gestures", async ({ page }, testInfo) => {
  await mount(page);
  async function touch(dx, dy = 0, cancel = false) {
    await page.locator("figure").evaluate((frame, { dx, dy, cancel }) => {
      // Synthetic pointer events do not own a native pointer capture.
      frame.setPointerCapture = () => {};
      frame.dispatchEvent(new PointerEvent("pointerdown", { pointerId: 7, pointerType: "touch", clientX: 300, clientY: 100 }));
      frame.dispatchEvent(new PointerEvent(cancel ? "pointercancel" : "pointerup",
        { pointerId: 7, pointerType: "touch", clientX: 300 + dx, clientY: 100 + dy }));
    }, { dx, dy, cancel });
  }
  await touch(-100); await card(page, 2);
  await touch(100); await card(page, 1);
  await touch(-100, 100); await card(page, 1);
  await touch(-100, 0, true); await card(page, 1);
  const header = await page.locator("header").boundingBox();
  const frame = await page.locator("figure").boundingBox();
  expect(frame.y).toBeGreaterThanOrEqual(header.y + header.height);
  expect(frame.height).toBeGreaterThan(200);
  // Fit actual notation ink, not the tall PNG's blank full-page margins.
  const viewport = await page.locator(".warm-up-ink").boundingBox();
  expect(viewport.width).toBeGreaterThan(500);
  expect(viewport.height).toBeGreaterThan(100);
  expect(viewport.height).toBeLessThanOrEqual(frame.height);
  await page.screenshot({ path: testInfo.outputPath("technical-landscape.png"), fullPage: true });
});

test("covered entry and background/overlay overlap pause before resuming; completion clears the overlay", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mount(page);
  await expect(page.locator(".rotate-hint")).toBeVisible();
  await page.clock.runFor(300000);
  await expect(page.getByRole("timer", { includeHidden: true })).toHaveText("5:00");
  await visibility(page, "hidden");
  await page.setViewportSize({ width: 844, height: 390 });
  await expect(page.locator(".rotate-hint")).toHaveJSProperty("hidden", true);
  await page.clock.runFor(60000);
  await expect(page.getByRole("timer")).toHaveText("5:00");
  await visibility(page, "visible"); await page.clock.runFor(1000);
  await expect(page.getByRole("timer")).toHaveText("4:59");
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator(".rotate-hint")).toHaveJSProperty("hidden", false);
  await page.clock.runFor(60000);
  await expect(page.getByRole("timer", { includeHidden: true })).toHaveText("4:59");
  await page.setViewportSize({ width: 844, height: 390 });
  await expect(page.locator(".rotate-hint")).toHaveJSProperty("hidden", true);
  await page.clock.runFor(299000);
  await expect(page.getByRole("heading", { name: "Warm up complete" })).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator(".rotate-hint")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Home" })).toBeVisible();
});

test("card failure is visible/retryable and retry keeps identity and countdown", async ({ page }) => {
  let first = true;
  await page.route("**/mozart-k545-1-allegro/m01.png", (route) => {
    if (first) { first = false; return route.fulfill({ status: 503, body: "unavailable" }); }
    return route.continue();
  });
  await mount(page, { ready: false });
  await expect(page.getByRole("alert")).toHaveText("Score card could not be loaded.");
  await expect(page.locator("figure img")).toHaveCount(0);
  await page.clock.runFor(3000);
  await page.getByRole("button", { name: "Retry card" }).click(); await card(page, 1);
  await expect(page.getByRole("timer")).toHaveText("4:57");
});

test("failed or invalid maps retry without guessed cards or changing selected passage", async ({ page }) => {
  let attempts = 0;
  await page.route("**/measure-map.json", async (route) => {
    attempts++;
    if (attempts === 1) return route.fulfill({ status: 503, body: "unavailable" });
    if (attempts === 2) {
      const response = await route.fetch(); const map = await response.json();
      map.cards[0].image = "https://example.invalid/unapproved.png";
      return route.fulfill({ json: map });
    }
    return route.continue();
  });
  await mount(page, { ready: false });
  await expect(page.getByRole("alert")).toBeVisible();
  await page.getByRole("button", { name: "Retry card" }).click();
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(page.locator("figure img")).toHaveCount(0);
  await page.getByRole("button", { name: "Retry card" }).click(); await card(page, 1);
  expect(attempts).toBe(3);
});

for (const origin of ["public", "student"]) {
  test(`${origin}: expiry error keeps Home visible through portrait rotation and disposal`, async ({ page }) => {
    await page.route("**/mozart-k545-1-allegro/m01.png", (route) => route.fulfill({ status: 404, body: "missing" }));
    await mount(page, { origin, ready: false });
    await expect(page.getByRole("alert")).toBeVisible();
    await page.clock.runFor(300000);
    await expect(page.getByRole("heading", { name: "Warm up complete" })).toHaveCount(0);
    await expect(page.getByRole("alert")).toContainText("Return Home");
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.getByRole("button", { name: "Home", exact: true })).toBeVisible();
    await expect(page.getByRole("alert")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Warm up unavailable", exact: true })).toBeFocused();
    await page.clock.runFor(60000);
    await page.getByRole("button", { name: "Home", exact: true }).click();
    await page.setViewportSize({ width: 844, height: 390 });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.clock.runFor(600000);
    await expect(page.locator("main")).toHaveText(origin + " home");
    await expect(page.locator(".rotate-hint")).toHaveCount(0);
    expect(await page.evaluate(() => window.events)).toEqual([origin]);
  });
}

for (const leave of [false, true]) {
  test(`late image cannot replace ${leave ? "disposed host" : "newer measure"}`, async ({ page }) => {
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    await page.route("**/mozart-k545-1-allegro/m01.png", async (route) => { await gate; await route.continue(); });
    await mount(page, { ready: false });
    if (leave) {
      await page.getByRole("button", { name: "Home", exact: true }).click();
    } else {
      await page.getByRole("button", { name: "Next measure" }).click(); await card(page, 2);
    }
    release();
    await page.waitForResponse("**/mozart-k545-1-allegro/m01.png");
    if (leave) {
      await page.clock.runFor(600000);
      await expect(page.locator("main")).toHaveText("public home");
    } else await card(page, 2);
  });
}

for (const mode of ["Normal", "Hard"]) {
  test(`shared swipe extraction preserves existing ${mode} public Practice`, async ({ page }) => {
    await page.goto(site.origin + "/apartmender/");
    if (mode === "Hard") await page.getByText("Hard", { exact: true }).click();
    await expect(page.getByLabel(mode, { exact: true })).toBeChecked();
    await page.getByRole("button", { name: "Czerny Op. 821, 2", exact: true }).click();
    // Normal unlocks browsing only after progressing beyond its first target.
    if (mode === "Normal") {
      for (let count = 0; count < 3; count++) await page.getByRole("button", { name: "Good", exact: true }).click();
      await page.getByRole("button", { name: "Advance", exact: true }).click();
    } else {
      while (await page.locator("#previous-card-btn").isEnabled()) await page.locator("#previous-card-btn").click();
      await page.locator("#next-card-btn").click();
    }
    const before = await page.locator("#card-meta").textContent();
    const expected = await page.locator("#card-image").getAttribute("src");
    await swipe(page, true);
    await expect(page.locator("#card-meta")).not.toHaveText(before);
    await swipe(page, false);
    await expect(page.locator("#card-image")).toHaveAttribute("src", expected);
    await expect(page.locator("#counter")).toHaveText("0");
    await page.clock.runFor(2000);
    await expect(page.locator("#practice-timer-value")).toHaveText("0:02");
  });
}


test("invalid branch/identity/origin cannot replace a live activity", async ({ page }) => {
  await mount(page);
  expect(await page.evaluate(() => {
    const root = document.querySelector("main"), before = root.firstChild;
    return [["bach-bwv779-slow-1-11", "public"], ["unknown", "student"],
      ["mozart-k545-scales-5-10", "https://example.invalid"]].map(([activityId, origin]) => {
      try { window.make({ root, activityId, origin, onHome() {} }); return false; }
      catch (error) { return error instanceof RangeError && root.firstChild === before; }
    });
  })).toEqual([true, true, true]);
});

for (const complete of [false, true]) {
  test(`host replacement/disposal silences retained controls (${complete ? "complete" : "active"})`, async ({ page }) => {
    await mount(page);
    if (complete) await page.clock.runFor(300000);
    await page.evaluate(() => {
      const old = [...document.querySelectorAll("button")];
      document.querySelector("main").textContent = "Signed out";
      window.activity.dispose(); window.activity.dispose();
      for (const button of old) button.dispatchEvent(new Event("click"));
      window.dispatchEvent(new Event("resize"));
    });
    await page.clock.runFor(600000);
    await expect(page.locator("main")).toHaveText("Signed out");
    expect(await page.evaluate(() => window.events)).toEqual([]);
  });
}

test("invalid ink bounds fail visibly rather than clipping or substituting notation", async ({ page }) => {
  await page.route("**/display-bounds.json", async (route) => {
    const response = await route.fetch(); const display = await response.json();
    display.cards[0].box[0] = -1;
    await route.fulfill({ json: display });
  });
  await mount(page, { ready: false });
  await expect(page.getByRole("alert")).toHaveText("Score card could not be loaded.");
  await expect(page.locator("figure img")).toHaveCount(0);
});
