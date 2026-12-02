import { test, expect } from "@playwright/test";
import { serveSite } from "./site.js";
import { SLOW_ACTIVITIES, TECHNICAL_CATEGORIES } from "../docs/warm-up/library.js";

test.use({ viewport: { width: 844, height: 390 } });
let site;
let errors;
let privateRequests;
test.beforeEach(async ({ page, context }) => {
  site = await serveSite();
  errors = [];
  privateRequests = [];
  page.on("pageerror", (error) => errors.push(error.message));
  context.on("request", (request) => {
    if (/supabase|\/auth\/|\/rest\/v1|\/login\//.test(request.url())) privateRequests.push(request.url());
  });
  await context.route(/https:\/\/fonts\./, (route) => route.abort());
});
test.afterEach(async ({ page }) => {
  try {
    expect(errors).toEqual([]);
    expect(privateRequests).toEqual([]);
  } finally {
    await page.close();
    await site.close();
  }
});

async function mount(page, origin) {
  await page.route(site.origin + "/warm-up-component.html", (route) => route.fulfill({
    contentType: "text/html",
    body: `<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width,initial-scale=1">
      <link rel="stylesheet" href="./styles.css"></head><body><main id="chooser"></main>
      <script type="module">
        import { createWarmUpChooser } from "./warm-up/chooser.js";
        window.events = [];
        window.chooser = createWarmUpChooser({ root: document.querySelector("#chooser"),
          origin: ${JSON.stringify(origin)}, onActivity: (launch) => window.events.push({ type: "activity", ...launch }),
          onHome: (origin) => window.events.push({ type: "home", origin }) });
      </script></body></html>`,
  }));
  await page.goto(site.origin + "/warm-up-component.html");
  await expect(page.getByRole("heading", { name: "Warm Up", exact: true })).toBeFocused();
}

const routes = [
  ...SLOW_ACTIVITIES.map((activity) => ({ activity, path: ["Slow Practice", activity.sectionLabel] })),
  ...TECHNICAL_CATEGORIES.flatMap((category) => category.activities.map((activity) => ({
    activity, path: ["Technical Exercises", category.label,
      ...(category.activities.length === 1 ? [] : [activity.sectionLabel])],
  }))),
];
for (const origin of ["public", "student"]) {
  for (const { activity, path } of routes) {
    test(`${origin}: ${activity.id} follows the exact chooser path`, async ({ page }) => {
      await mount(page, origin);
      await expect(page.locator(".warm-up-chooser > div.piece-list button"))
        .toHaveText(["Slow Practice", "Technical Exercises"]);
      for (const label of path) {
        expect(await page.evaluate(() => window.events)).toEqual([]);
        await page.getByRole("button", { name: label, exact: true }).click();
      }
      expect(await page.evaluate(() => window.events)).toEqual([{ type: "activity", activityId: activity.id, origin }]);
      await expect(page.getByRole("button", { name: "Home", exact: true })).toBeDisabled();
      expect(await page.evaluate(() => ({ local: localStorage.length, session: sessionStorage.length })))
        .toEqual({ local: 0, session: 0 });
      await expect(page.getByText(/Normal|Hard|Good|Mistake|Advance|5:00/)).toHaveCount(0);
    });
  }
  test(`${origin}: category order, passage order, Back and Home preserve launch context`, async ({ page }) => {
    await mount(page, origin);
    await page.getByRole("button", { name: "Slow Practice", exact: true }).click();
    await expect(page.locator(".warm-up-chooser > div.piece-list button"))
      .toHaveText(SLOW_ACTIVITIES.map((activity) => activity.sectionLabel));
    await page.getByRole("button", { name: "Back", exact: true }).click();
    await page.getByRole("button", { name: "Technical Exercises", exact: true }).click();
    await expect(page.locator(".warm-up-chooser > div.piece-list button"))
      .toHaveText(["Alberti Bass", "Trills", "Scales", "Arpeggios"]);
    for (const name of ["Alberti Bass", "Arpeggios"]) {
      await page.getByRole("button", { name, exact: true }).click();
      await expect(page.locator(".warm-up-chooser > div.piece-list button"))
        .toHaveText(TECHNICAL_CATEGORIES.find((category) => category.label === name).activities.map((item) => item.sectionLabel));
      await page.getByRole("button", { name: "Back", exact: true }).click();
    }
    await page.getByRole("button", { name: "Home", exact: true }).click();
    expect(await page.evaluate(() => window.events)).toEqual([{ type: "home", origin }]);
  });
}

test("native keyboard buttons and focus move through the vertical list", async ({ page, browserName }, testInfo) => {
  await mount(page, "public");
  // macOS WebKit follows the system preference: Option-Tab includes buttons.
  await page.keyboard.press(browserName === "webkit" && process.platform === "darwin" ? "Alt+Tab" : "Tab");
  await expect(page.getByRole("button", { name: "Slow Practice", exact: true })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "Slow Practice", exact: true })).toBeFocused();
  const buttons = page.locator(".warm-up-chooser > div.piece-list button");
  const boxes = await buttons.evaluateAll((nodes) => nodes.map((node) => {
    const box = node.getBoundingClientRect(); return { top: box.top, bottom: box.bottom, left: box.left };
  }));
  expect(boxes[1].top).toBeGreaterThan(boxes[0].bottom);
  expect(boxes[2].top).toBeGreaterThan(boxes[1].bottom);
  expect(new Set(boxes.map((box) => box.left)).size).toBe(1);
  await page.screenshot({ path: testInfo.outputPath("warm-up-chooser.png"), fullPage: true });
  // macOS WebKit follows the system preference: Option-Tab includes buttons.
  await page.keyboard.press(browserName === "webkit" && process.platform === "darwin" ? "Alt+Tab" : "Tab");
  await page.keyboard.press("Space");
  expect(await page.evaluate(() => window.events)).toHaveLength(1);
});

test("disposed components cannot dispatch retained button events", async ({ page }) => {
  await mount(page, "student");
  await page.evaluate(() => {
    const home = [...document.querySelectorAll("button")].find((node) => node.textContent === "Home");
    window.chooser.dispose();
    window.chooser.dispose();
    home.click();
  });
  expect(await page.evaluate(() => window.events)).toEqual([]);
  await expect(page.locator("#chooser")).toBeEmpty();
});

test("cleanup preserves a replacement activity mounted by its host", async ({ page }) => {
  await mount(page, "public");
  await page.evaluate(() => {
    const activity = document.createElement("p");
    activity.textContent = "Host-owned activity";
    document.querySelector("#chooser").replaceChildren(activity);
    window.chooser.dispose();
  });
  await expect(page.locator("#chooser")).toHaveText("Host-owned activity");
  expect(await page.evaluate(() => window.events)).toEqual([]);
});

test("public Home activates Warm Up above the unchanged six Pieces", async ({ page }) => {
  await page.goto(site.origin + "/");
  await expect(page.locator("#piece-list .piece-btn:not([data-warm-up])")).toHaveCount(6);
  await expect(page.getByRole("button", { name: "Warm Up", exact: true })).toHaveCount(1);
  await expect(page.getByLabel("Normal", { exact: true })).toBeChecked();
});

test('Technical chooser retains score attribution outside the activity', async ({ page }) => {
  await mount(page, 'public');
  await expect(page.locator('.warm-up-credit')).toHaveCount(0);
  await page.getByRole('button', { name: 'Technical Exercises', exact: true }).click();
  const credit = page.getByRole('link', { name: 'Score: Alejandro Sierra · CC BY-SA 3.0', exact: true });
  await expect(credit).toBeVisible();
  await expect(credit).toHaveAttribute('href', /\/warm-up\/mozart-k545-1-allegro\/LICENSE-AND-ATTRIBUTION\.md$/);
  const response = await page.request.get(await credit.getAttribute('href'));
  expect(response.ok()).toBe(true);
  expect(await response.text()).toContain('Encoding and engraving: Alejandro Sierra');
});
