import test from "node:test";
import assert from "node:assert/strict";
import { readPublicWarmUpRoute } from "../docs/warm-up/public-entry.js";
import { WARM_UP_ACTIVITIES } from "../docs/warm-up/library.js";

test("public reload route retains exactly the fixed activity and public origin", () => {
  assert.deepEqual(readPublicWarmUpRoute("#warm-up/public"), { origin: "public", activityId: null });
  for (const activity of WARM_UP_ACTIVITIES) {
    assert.deepEqual(readPublicWarmUpRoute(`#warm-up/public/${activity.id}`),
      { origin: "public", activityId: activity.id });
  }
});

test("invalid public routes cannot select private origins, Pieces or redirects", () => {
  for (const hash of ["", "#warm-up", "#warm-up/public/", "#warm-up/student/bach-bwv779-slow-1-11",
    "#warm-up/public/__proto__", "#warm-up/public/czerny-op-821-no-2",
    "#warm-up/public/https://example.com", "#warm-up/public/../login/practice/",
    "#warm-up/public/bach-bwv779-slow-1-11/extra", "#warm-up/public/bach-bwv779-slow-1-11?time=1",
    "#warm-up/public/%62ach-bwv779-slow-1-11"]) assert.equal(readPublicWarmUpRoute(hash), null);
});
