import { randomUUID } from "node:crypto";
import { test, expect } from "@playwright/test";
import { createLocalTeacherFixture } from "../test/local-supabase-fixture.js";
import { serveSite } from "./site.js";

test("the Teacher sees one weekly row across passages, archive and reassignment", async ({ page }) => {
  const { config, userId, session, identities } = await createLocalTeacherFixture();
  const teacher = identities.TeacherA.session;
  async function rpc(actor, name, args) {
    const res = await fetch(config.projectUrl + "/rest/v1/rpc/" + name, {
      method: "POST", headers: { apikey: config.publishableKey, Authorization: "Bearer " + actor.access_token,
        "Content-Type": "application/json" }, body: JSON.stringify(args),
    });
    expect(res.status, name).toBe(200);
    return res.json();
  }
  async function publish(slots) {
    const target = { target_student_id: userId };
    const plan = await rpc(teacher, "teacher_student_practice_slots_v1", target);
    const result = await rpc(teacher, "teacher_publish_practice_slots_v1",
      { ...target, expected_revision: plan.revision, requested_slots: slots });
    expect(result.outcome).toBe("plan");
    return result.slots;
  }
  const metrics = await rpc(teacher, "teacher_student_practice_v1", { target_student_id: userId });
  let end = Date.parse(metrics.student.completedWeek.startsAt) + 3600000;
  async function practice(slot, seconds, version = 2) {
    const start = end;
    end += seconds * 1000;
    const payload = { eventVersion: version, eventId: randomUUID(), assignmentId: slot.assignmentId,
      clientStartedAt: new Date(start).toISOString(), clientEndedAt: new Date(end).toISOString(),
      durationSeconds: seconds, credentialGeneration: 1 };
    if (version === 2) payload.instructionId = slot.instructionId;
    expect((await rpc(session, "student_ingest_practice_session_v" + version, { payload })).outcome).toBe("accepted");
  }
  const opening = { slug: "bach-bwv-779-invention-no-8", hands: "right", firstBar: 1, lastBar: 4 };
  const [first, last, left] = await publish([opening, { ...opening, firstBar: 29, lastBar: 32 }, { ...opening, hands: "left" }]);
  await practice(first, 60, 1);
  const site = await serveSite();
  try {
    await page.route(/\/auth\/v1\/token\?grant_type=password/, async route => {
      if (route.request().method() !== "POST") return route.continue();
      await route.fulfill({ json: teacher, headers: { "access-control-allow-origin": "*" } });
    });
    await page.goto(site.origin + "/login/");
    await page.getByLabel("Email").fill(teacher.user.email);
    await page.getByLabel("Password", { exact: true }).fill("local-test-password");
    await page.getByRole("button", { name: "Continue" }).click();
    const row = page.locator("#teacher-table tbody tr").filter({ hasText: "Integration Student" });
    const expectMinutes = async ({ total, left, right, together }) => {
      await expect(row).toHaveCount(1);
      await expect(row.locator("td").nth(2)).toHaveText(total);
      await expect(row.locator("td").nth(3)).toHaveText(left);
      await expect(row.locator("td").nth(4)).toHaveText(right);
      await expect(row.locator("td").nth(5)).toHaveText(together);
    };
    await expectMinutes({ total: "1 min", left: "0 min", right: "0 min", together: "0 min" });
    await practice(first, 120);
    await practice(last, 180);
    await practice(left, 60);
    const [both] = await publish([{ ...opening, hands: "together" }, null, null]);
    await practice(both, 120);
    const mixedWeek = { total: "9 min", left: "1 min", right: "5 min", together: "2 min" };
    await row.getByRole("link").click();
    await expect(page.getByRole("columnheader", { name: "Hands together" })).toBeVisible();
    await expectMinutes(mixedWeek);
    await publish([null, null, null]);
    await page.getByRole("button", { name: "Refresh", exact: true }).click();
    await expect(row).toContainText("(archived)");
    await expectMinutes(mixedWeek);
    await publish([opening, null, null]);
    await page.getByRole("button", { name: "Refresh", exact: true }).click();
    await expectMinutes(mixedWeek);
    await expect(row).not.toContainText("(archived)");
  } finally { await site.close(); }
});
