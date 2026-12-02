import { test, expect } from "@playwright/test";
import { serveSite } from "./site.js";
import { warmUpStorage } from "./warm-up-storage.js";
import { SLOW_ACTIVITIES, TECHNICAL_CATEGORIES, WARM_UP_ACTIVITIES } from "../docs/warm-up/library.js";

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
  await page.addInitScript(() => {
    // Existing login-like storage and a Hard preference must not redirect a
    // public launch, trigger private access, or become Warm Up state.
    localStorage.setItem("sb-test-auth-token", JSON.stringify({ access_token: "synthetic-not-a-credential" }));
    localStorage.setItem("apartmender.practice-mode", "hard");
    window.warmUpWrites = [];
    const setItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function (...args) {
      window.warmUpWrites.push(["storage", ...args]);
      return setItem.apply(this, args);
    };
    const open = IDBFactory.prototype.open;
    IDBFactory.prototype.open = function (...args) {
      window.warmUpWrites.push(["indexedDB", ...args]);
      return open.apply(this, args);
    };
  });
  const start = new Date("2026-12-01T11:00:00Z");
  await page.clock.install({ time: start });
  await page.clock.pauseAt(new Date(start.getTime() + 1000));
});
test.afterEach(async ({ page }) => {
  try {
    expect(errors).toEqual([]); expect(privateRequests).toEqual([]); expect(writes).toEqual([]);
    expect(await page.evaluate(() => window.warmUpWrites)).toEqual([]);
  } finally { await page.close(); await site.close(); }
});
function url(hash = "") { return site.origin + "/apartmender/" + hash; }
async function home(page) {
  await expect(page.locator("#home")).toBeVisible();
  await expect(page.locator("#warm-up")).toBeHidden();
  await expect(page.locator("#practice")).toBeHidden();
  expect(page.url()).toBe(url());
  await expect(page.getByLabel("Hard", { exact: true })).toBeChecked();
}
async function launch(page, activity) {
  await page.goto(url());
  const before = await page.locator("#piece-list button").allTextContents();
  const collection = await page.evaluate(async () => {
    const [catalog, collection] = await Promise.all(["pieces.json", "general-practice-collection.json"]
      .map(async (path) => (await fetch(path)).json()));
    const { generalPracticePieces } = await import("./piece-catalog.js");
    return generalPracticePieces(catalog, collection).map((piece) => piece.label);
  });
  expect(before).toEqual(["Warm Up", ...collection]);
  await page.getByRole("button", { name: "Warm Up", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Warm Up", exact: true })).toBeFocused();
  await expect(page.getByRole("button")).toHaveText(["Slow Practice", "Technical Exercises", "Home"]);
  await page.clock.runFor(600000); // choosing consumes none of the next activity
  if (activity.branch === "slow") {
    await page.getByRole("button", { name: "Slow Practice", exact: true }).click();
    await expect(page.locator(".warm-up-chooser > div.piece-list button")).toHaveText(SLOW_ACTIVITIES.map((item) => item.sectionLabel));
    await page.getByRole("button", { name: activity.sectionLabel, exact: true }).click();
  } else {
    await page.getByRole("button", { name: "Technical Exercises", exact: true }).click();
    await expect(page.locator(".warm-up-chooser > div.piece-list button")).toHaveText(TECHNICAL_CATEGORIES.map((item) => item.label));
    const category = TECHNICAL_CATEGORIES.find((item) => item.id === activity.category);
    await page.getByRole("button", { name: category.label, exact: true }).click();
    if (category.activities.length === 2) {
      await expect(page.locator(".warm-up-chooser > div.piece-list button")).toHaveText(category.activities.map((item) => item.sectionLabel));
      await page.getByRole("button", { name: activity.sectionLabel, exact: true }).click();
    }
  }
  expect(page.url()).toBe(url(`#warm-up/public/${activity.id}`));
  await expect(page.getByRole("timer")).toHaveText("5:00");
}
async function card(page, number) {
  await expect(page.locator("#warm-up figure")).toHaveAttribute("data-measure", String(number));
  await expect.poll(() => page.locator("#warm-up figure img").evaluate((image) => image.complete && image.naturalWidth > 100)).toBe(true);
}
async function visibility(page, state) {
  await page.evaluate((value) => {
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => value });
    document.dispatchEvent(new Event("visibilitychange"));
  }, state);
}

for (const activity of WARM_UP_ACTIVITIES) {
  test(`public journey: ${activity.id}, fresh reload, completion and origin Home`, async ({ page }) => {
    await launch(page, activity);
    const storageBefore = await warmUpStorage(page);
    if (activity.branch === "slow") {
      await expect(page.locator(".warm-up-instruction")).toContainText(activity.sectionLabel.toLowerCase());
      await expect(page.locator("#warm-up img, #warm-up svg, #warm-up .card-nav")).toHaveCount(0);
    } else {
      await expect(page.getByRole("heading")).toContainText(activity.sectionLabel);
      await card(page, activity.firstMeasure);
      await expect(page.getByRole("button", { name: "Previous measure" })).toBeDisabled();
      for (const measure of activity.measures.slice(1)) {
        await page.getByRole("button", { name: "Next measure" }).click(); await card(page, measure);
      }
      await expect(page.getByRole("button", { name: "Next measure" })).toBeDisabled();
    }
    await expect(page.locator("#home")).toBeHidden();
    await expect(page.locator("#practice")).toBeHidden();
    await expect(page.getByRole("button", { name: /Good|Mistake|Advance|Pause|Resume|Reset|Start/ })).toHaveCount(0);
    await page.clock.runFor(65000);
    await expect(page.getByRole("timer")).toHaveText("3:55");
    const selectedUrl = page.url();
    expect(await page.evaluate(() => window.warmUpWrites)).toEqual([]);
    expect(await warmUpStorage(page)).toEqual(storageBefore);
    await page.reload();
    expect(page.url()).toBe(selectedUrl);
    await expect(page.getByRole("timer")).toHaveText("5:00");
    if (activity.branch === "technical") await card(page, activity.firstMeasure);
    await page.clock.runFor(300000);
    await expect(page.getByRole("heading", { name: "Warm up complete", exact: true })).toBeFocused();
    await expect(page.getByRole("button")).toHaveText(["Home"]);
    await page.getByRole("button", { name: "Home", exact: true }).click();
    await home(page);
    await expect(page.getByRole("button", { name: "Warm Up", exact: true })).toBeFocused();
    expect(await warmUpStorage(page)).toEqual(storageBefore);
    expect(await page.evaluate(() => window.warmUpWrites)).toEqual([]);
    await page.reload(); await home(page);
    expect(await warmUpStorage(page)).toEqual(storageBefore);
  });
}

test("chooser Back/Home and early activity Home clear reload identity without losing public mode", async ({ page }) => {
  await page.goto(url());
  await page.getByRole("button", { name: "Warm Up", exact: true }).click();
  await page.getByRole("button", { name: "Technical Exercises", exact: true }).click();
  await page.getByRole("button", { name: "Alberti Bass", exact: true }).click();
  await page.getByRole("button", { name: "Back", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Technical Exercises", exact: true })).toBeFocused();
  await page.getByRole("button", { name: "Back", exact: true }).click();
  await page.getByRole("button", { name: "Home", exact: true }).click();
  await home(page);
  await launch(page, SLOW_ACTIVITIES[2]);
  await page.clock.runFor(10000);
  await page.getByRole("button", { name: "Home", exact: true }).click();
  await page.clock.runFor(600000);
  await home(page);
  await page.reload(); await home(page);
});

test("real public activity pauses on background/portrait overlap and enters covered without consuming time", async ({ page }) => {
  const activity = TECHNICAL_CATEGORIES[1].activities[0];
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(url(`#warm-up/public/${activity.id}`));
  await expect(page.locator("#warm-up .rotate-hint")).toBeVisible();
  await expect(page.getByRole("timer", { includeHidden: true })).toHaveText("5:00");
  await page.clock.runFor(30000);
  await visibility(page, "hidden");
  await page.setViewportSize({ width: 844, height: 390 });
  await expect(page.locator("#warm-up .rotate-hint")).toBeHidden();
  await expect(page.locator("#warm-up .rotate-hint")).toHaveJSProperty("hidden", true);
  await page.clock.runFor(30000);
  await expect(page.getByRole("timer")).toHaveText("5:00");
  await visibility(page, "visible"); await card(page, 13);
  await page.clock.runFor(2000);
  await expect(page.getByRole("timer")).toHaveText("4:58");
  await visibility(page, "hidden"); await page.clock.runFor(20000);
  await visibility(page, "visible"); await page.clock.runFor(1000);
  await expect(page.getByRole("timer")).toHaveText("4:57");
  await page.getByRole("button", { name: "Home", exact: true }).click();
  await home(page);
  await page.clock.runFor(600000); await home(page);
});

for (const hash of ["#warm-up/student/bach-bwv779-slow-1-11", "#warm-up/public/https://example.com",
  "#warm-up/public/czerny-op-821-no-2", "#warm-up/public/bach-bwv779-slow-1-11/extra"]) {
  test(`invalid reload route returns public Home: ${hash}`, async ({ page }) => {
    await page.goto(url(hash)); await home(page);
    await expect(page.getByRole("timer")).toHaveCount(0);
  });
}

test("hash navigation disposes old activity and public Practice without replaying either timer", async ({ page }) => {
  await page.goto(url());
  await page.getByRole("button", { name: "Czerny Op. 821, 2", exact: true }).click();
  await page.clock.runFor(2000);
  await expect(page.locator("#practice-timer-value")).toHaveText("0:02");
  await page.evaluate(() => { location.hash = "warm-up/public/mozart-k545-alberti-bass-1-4"; });
  await card(page, 1);
  await expect(page.locator("#practice")).toBeHidden();
  await expect(page.locator("#practice-timer-value")).toHaveText("0:00");
  await page.evaluate(() => { location.hash = "warm-up/public/bach-bwv779-slow-26-34"; });
  await expect(page.locator(".warm-up-slow")).toBeVisible();
  await page.clock.runFor(1000);
  await expect(page.getByRole("timer")).toHaveText("4:59");
  await expect(page.locator(".warm-up-technical-host")).toHaveCount(0);
  await page.evaluate(() => { location.hash = "warm-up/public/unknown"; });
  await home(page);
  await page.clock.runFor(600000); await home(page);
});

test("public entry and landscape score use the existing tile and card presentation", async ({ page }, testInfo) => {
  await launch(page, TECHNICAL_CATEGORIES[0].activities[0]);
  await card(page, 1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath("public-warm-up.png"), fullPage: true });
});
