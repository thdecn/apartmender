import { test, expect } from "@playwright/test";
import { serveSite } from "./site.js";

let site;
let errors;
let privateRequests;
test.use({ viewport: { width: 844, height: 390 }, hasTouch: true });
test.beforeEach(async ({ page, context }) => {
  site = await serveSite(); errors = []; privateRequests = [];
  page.on("pageerror", (error) => errors.push(error.message));
  context.on("request", (request) => {
    if (/supabase|\/auth\/|\/rest\/v1|\/login\//.test(request.url())) privateRequests.push(request.url());
  });
  await context.route(/https:\/\/fonts\./, (route) => route.abort());
  const start = new Date("2026-11-29T08:00:00Z");
  await page.clock.install({ time: start });
  await page.clock.pauseAt(new Date(start.getTime() + 1000));
});
test.afterEach(async ({ page }) => {
  try { expect(errors).toEqual([]); expect(privateRequests).toEqual([]); }
  finally { await page.close(); await site.close(); }
});

async function mount(page, { obscured = false, origin = "public" } = {}) {
  // Only the fixture owns selection/markup. The real controller owns timing.
  await page.route(site.origin + "/warm-up-clock.html**", (route) => route.fulfill({
    contentType: "text/html",
    body: `<!doctype html><html lang="en"><body>
      <div id="rotate-hint" ${obscured ? "" : "hidden"}>Rotate your phone to landscape</div>
      <main><output id="remaining"></output><button id="home">Home</button></main>
      <script type="module">
        import { attachWarmUpTimer } from "./warm-up/timer-lifecycle.js";
        window.events = []; window.changes = 0;
        const query = new URL(location.href).searchParams;
        window.selection = { activityId: query.get("activity"), origin: query.get("origin") };
        window.timer = attachWarmUpTimer({ overlay: document.querySelector("#rotate-hint"),
          onChange(state) { window.changes++; document.querySelector("#remaining").textContent = state.text; },
          onComplete() { window.events.push("complete"); document.querySelector("main").textContent = "Warm up complete"; } });
        document.querySelector("#home").onclick = () => { window.timer.dispose(); window.events.push("home"); };
      </script></body></html>`,
  }));
  await page.goto(site.origin + `/warm-up-clock.html?activity=bach-bwv779-slow-1-11&origin=${origin}`);
  await expect(page.locator("#remaining")).toHaveText("5:00");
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

test("exactly 300000 foreground milliseconds replace the activity once without negative time", async ({ page }) => {
  await mount(page);
  await page.clock.runFor(299999);
  await expect(page.locator("#remaining")).toHaveText("0:01");
  await page.clock.runFor(1);
  await expect(page.locator("main")).toHaveText("Warm up complete");
  await page.clock.runFor(60000);
  expect(await page.evaluate(() => window.events)).toEqual(["complete"]);
  expect(await page.evaluate(() => window.timer.snapshot().remainingMs)).toBe(0);
});

test("background and rotation-overlay overlap require both conditions to clear", async ({ page }) => {
  await mount(page, { origin: "student" });
  await page.clock.runFor(10000);
  await visibility(page, "hidden");
  await page.clock.runFor(60000);
  await overlay(page, false);
  await visibility(page, "visible");
  await page.clock.runFor(60000);
  await expect(page.locator("#remaining")).toHaveText("4:50");
  await page.evaluate(() => { window.dispatchEvent(new Event("resize")); window.dispatchEvent(new Event("orientationchange")); });
  await page.clock.runFor(60000);
  await expect(page.locator("#remaining")).toHaveText("4:50");
  await overlay(page, true);
  await page.clock.runFor(290000);
  expect(await page.evaluate(() => window.events)).toEqual(["complete"]);
});

test("activity opened underneath an existing overlay consumes no countdown", async ({ page }) => {
  await mount(page, { obscured: true });
  await page.clock.runFor(300000);
  await expect(page.locator("#remaining")).toHaveText("5:00");
  await overlay(page, true);
  await page.clock.runFor(1000);
  await expect(page.locator("#remaining")).toHaveText("4:59");
});

test("pagehide pauses even while document reports visible; pageshow resumes", async ({ page }) => {
  await mount(page);
  await page.clock.runFor(1000);
  await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
  await page.clock.runFor(60000);
  await expect(page.locator("#remaining")).toHaveText("4:59");
  await page.evaluate(() => window.dispatchEvent(new Event("pageshow")));
  await page.clock.runFor(1000);
  await expect(page.locator("#remaining")).toHaveText("4:58");
});

for (const origin of ["public", "student"]) {
  test(`${origin}: reload retains the fixture's valid identity/origin but creates a fresh countdown`, async ({ page }) => {
    await mount(page, { origin });
    const selection = await page.evaluate(() => window.selection);
    await page.clock.runFor(120000);
    await expect(page.locator("#remaining")).toHaveText("3:00");
    await page.reload();
    await expect(page.locator("#remaining")).toHaveText("5:00");
    expect(await page.evaluate(() => window.selection)).toEqual(selection);
    expect(await page.evaluate(() => ({ local: localStorage.length, session: sessionStorage.length })))
      .toEqual({ local: 0, session: 0 });
  });
}

test("Home/unmount cancels callbacks, timers and observers without completing", async ({ page }) => {
  await mount(page);
  await page.clock.runFor(1000);
  await page.getByRole("button", { name: "Home", exact: true }).click();
  const count = await page.evaluate(() => window.changes);
  await overlay(page, false); await visibility(page, "hidden");
  await page.clock.runFor(600000);
  expect(await page.evaluate(() => window.events)).toEqual(["home"]);
  expect(await page.evaluate(() => window.changes)).toBe(count);
});

test("unmounted Warm Up code leaves the recorded Practice clock and controls unchanged", async ({ page }) => {
  await page.goto(site.origin + "/");
  await expect(page.getByLabel("Normal", { exact: true })).toBeChecked();
  await page.getByRole("button", { name: "Czerny Op. 821, 2", exact: true }).click();
  await expect(page.locator("#practice-timer-value")).toHaveText("0:00");
  await page.clock.runFor(2000);
  await expect(page.locator("#practice-timer-value")).toHaveText("0:02");
  await page.getByRole("button", { name: "Good", exact: true }).click();
  await expect(page.locator("#counter")).toHaveText("1");
});
