import { test, expect } from "@playwright/test";
import { serveSite } from "./site.js";
import { SLOW_ACTIVITIES } from "../docs/warm-up/library.js";

let site, errors, privateRequests, writes;
test.use({ viewport: { width: 844, height: 390 } });
test.beforeEach(async ({ page, context }) => {
  site = await serveSite({ basePath: "/apartmender" });
  errors = []; privateRequests = []; writes = [];
  page.on("pageerror", (error) => errors.push(error.message));
  context.on("request", (request) => {
    if (/supabase|\/auth\/|\/rest\/v1|\/login\//.test(request.url())) privateRequests.push(request.url());
    if (request.method() !== "GET") writes.push(request.url());
  });
  await context.route(/https:\/\/fonts\./, (route) => route.abort());
  const start = new Date("2026-11-30T08:00:00Z");
  await page.clock.install({ time: start });
  await page.clock.pauseAt(new Date(start.getTime() + 1000));
});
test.afterEach(async ({ page }) => {
  try {
    expect(errors).toEqual([]); expect(privateRequests).toEqual([]); expect(writes).toEqual([]);
  } finally { await page.close(); await site.close(); }
});

async function mount(page, { origin = "public", activityId = SLOW_ACTIVITIES[0].id,
  obscured = false, completionOnly = false } = {}) {
  await page.route(site.origin + "/apartmender/warm-up-screen.html**", (route) => route.fulfill({
    contentType: "text/html",
    body: `<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width,initial-scale=1">
      <link rel="stylesheet" href="./styles.css"></head><body>
      <div id="rotate-hint" ${obscured ? "" : "hidden"}>Rotate your phone to landscape</div>
      <main></main><script type="module">
        import { createSlowPractice } from "./warm-up/slow-practice.js";
        import { createWarmUpCompletion } from "./warm-up/completion.js";
        const query = new URL(location.href).searchParams;
        window.events = [];
        window.selection = { activityId: query.get("activity"), origin: query.get("origin") };
        const root = document.querySelector("main");
        const options = { root, ...window.selection, overlay: document.querySelector("#rotate-hint"),
          onHome(origin) { window.events.push(origin); root.textContent = origin + " home"; } };
        window.make = (options) => createSlowPractice(options);
        window.screen = ${completionOnly ? "createWarmUpCompletion" : "createSlowPractice"}(options);
      </script></body></html>`,
  }));
  await page.goto(site.origin + `/apartmender/warm-up-screen.html?activity=${activityId}&origin=${origin}`);
  if (completionOnly) await expect(page.getByRole("heading", { name: "Warm up complete", exact: true })).toBeFocused();
  else await expect(page.getByRole("timer")).toHaveText("5:00");
}
async function visibility(page, value) {
  await page.evaluate((state) => {
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => state });
    document.dispatchEvent(new Event("visibilitychange"));
  }, value);
}
async function overlay(page, hidden) {
  await page.evaluate((value) => { document.querySelector("#rotate-hint").hidden = value; }, hidden);
}

for (const origin of ["public", "student"]) {
  for (const activity of SLOW_ACTIVITIES) {
    test(`${origin}: ${activity.id} has inline time and completes into the shared Home screen`, async ({ page }) => {
      await mount(page, { origin, activityId: activity.id });
      await expect(page.locator(".warm-up-instruction")).toHaveText(
        `Practice ${activity.pieceLabel}, ${activity.sectionLabel.toLowerCase()}, slowly for 5:00`);
      await expect(page.locator(".warm-up-instruction")).toBeFocused();
      await expect(page.getByRole("button")).toHaveText(["Home"]);
      await expect(page.locator("img, svg, audio, canvas, input")).toHaveCount(0);
      await page.clock.runFor(151000);
      await expect(page.getByRole("timer")).toHaveText("2:29");
      await page.clock.runFor(149000);
      await expect(page.locator(".warm-up-slow")).toHaveCount(0);
      await expect(page.getByRole("heading", { name: "Warm up complete", exact: true })).toBeFocused();
      await expect(page.getByRole("button")).toHaveText(["Home"]);
      const heading = await page.getByRole("heading").boundingBox();
      const home = await page.getByRole("button").boundingBox();
      expect(home.y).toBeGreaterThanOrEqual(heading.y + heading.height);
      await page.clock.runFor(600000);
      await page.getByRole("button", { name: "Home", exact: true }).click();
      await expect(page.locator("main")).toHaveText(origin + " home");
      expect(await page.evaluate(() => window.events)).toEqual([origin]);
      expect(await page.evaluate(() => [localStorage.length, sessionStorage.length])).toEqual([0, 0]);
    });
  }
  test(`${origin}: Home before expiry exits immediately and old controls cannot fire again`, async ({ page }) => {
    await mount(page, { origin });
    await page.clock.runFor(50000);
    await page.evaluate(() => { window.oldHome = document.querySelector("button"); });
    await page.getByRole("button", { name: "Home", exact: true }).click();
    await page.evaluate(() => window.oldHome.dispatchEvent(new Event("click")));
    await visibility(page, "hidden"); await overlay(page, false);
    await page.clock.runFor(600000);
    await expect(page.locator("main")).toHaveText(origin + " home");
    expect(await page.evaluate(() => window.events)).toEqual([origin]);
  });
  test(`${origin}: reload remounts the retained selection with fresh five minutes`, async ({ page }) => {
    await mount(page, { origin, activityId: SLOW_ACTIVITIES[2].id });
    const selection = await page.evaluate(() => window.selection);
    await page.clock.runFor(120000);
    await expect(page.getByRole("timer")).toHaveText("3:00");
    await page.reload();
    await expect(page.getByRole("timer")).toHaveText("5:00");
    expect(await page.evaluate(() => window.selection)).toEqual(selection);
    await page.getByRole("button", { name: "Home", exact: true }).click();
    expect(await page.evaluate(() => window.events)).toEqual([origin]);
  });
}

test("covered entry and overlapping background/overlay pauses consume no hidden time", async ({ page }) => {
  await mount(page, { obscured: true });
  await page.clock.runFor(300000);
  await expect(page.getByRole("timer")).toHaveText("5:00");
  await visibility(page, "hidden"); await overlay(page, true);
  await page.clock.runFor(60000);
  await expect(page.getByRole("timer")).toHaveText("5:00");
  await visibility(page, "visible");
  await page.clock.runFor(10000);
  await expect(page.getByRole("timer")).toHaveText("4:50");
  await visibility(page, "hidden"); await overlay(page, false);
  await visibility(page, "visible"); await page.clock.runFor(60000);
  await expect(page.getByRole("timer")).toHaveText("4:50");
  await overlay(page, true);
  await page.clock.runFor(1000);
  await expect(page.getByRole("timer")).toHaveText("4:49");
  await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
  await page.clock.runFor(60000);
  await expect(page.getByRole("timer")).toHaveText("4:49");
  await page.evaluate(() => window.dispatchEvent(new Event("pageshow")));
  await page.clock.runFor(1000);
  await expect(page.getByRole("timer")).toHaveText("4:48");
});

for (const completed of [false, true]) {
  test(`host/session teardown preserves replacement content (${completed ? "completed" : "active"})`, async ({ page }) => {
    await mount(page);
    if (completed) await page.clock.runFor(300000);
    await page.evaluate(() => {
      window.oldHome = document.querySelector("button");
      document.querySelector("main").textContent = "Signed out";
      window.screen.dispose(); window.screen.dispose();
      window.oldHome.dispatchEvent(new Event("click"));
    });
    await overlay(page, false); await visibility(page, "hidden");
    await page.clock.runFor(600000);
    await expect(page.locator("main")).toHaveText("Signed out");
    expect(await page.evaluate(() => window.events)).toEqual([]);
  });
}

test("Technical Exercises can reuse completion without starting another timer", async ({ page }) => {
  await mount(page, { origin: "student", completionOnly: true });
  await page.clock.runFor(600000);
  await expect(page.getByRole("heading")).toHaveText("Warm up complete");
  await page.getByRole("button", { name: "Home", exact: true }).click();
  expect(await page.evaluate(() => window.events)).toEqual(["student"]);
});

test("invalid activity/origin and technical IDs fail before replacing a mounted screen", async ({ page }) => {
  await mount(page);
  const failures = await page.evaluate(() => {
    const root = document.querySelector("main");
    return [["unknown", "public"], ["bach-bwv779-slow-1-11", "https://example.com"],
      ["mozart-k545-scales-5-10", "student"]].map(([activityId, origin]) => {
      const before = root.firstChild;
      try { window.make({ root, activityId, origin, onHome() {} }); return false; }
      catch (error) { return error instanceof RangeError && root.firstChild === before; }
    });
  });
  expect(failures).toEqual([true, true, true]);
  await expect(page.getByRole("timer")).toHaveText("5:00");
});

test("small portrait layout retains sentence and keyboard Home without changing public Practice", async ({ page, browserName }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mount(page);
  await page.keyboard.press(browserName === "webkit" && process.platform === "darwin" ? "Alt+Tab" : "Tab");
  await expect(page.getByRole("button", { name: "Home", exact: true })).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath("slow-practice.png"), fullPage: true });
  await page.keyboard.press("Enter");
  await page.goto(site.origin + "/apartmender/");
  await expect(page.getByRole("button", { name: "Warm Up", exact: true })).toHaveCount(1);
  await expect(page.getByLabel("Normal", { exact: true })).toBeChecked();
  await page.getByRole("button", { name: "Czerny Op. 821, 2", exact: true }).click();
  await page.clock.runFor(2000);
  await expect(page.locator("#practice-timer-value")).toHaveText("0:02");
  await page.getByRole("button", { name: "Good", exact: true }).click();
  await expect(page.locator("#counter")).toHaveText("1");
});
