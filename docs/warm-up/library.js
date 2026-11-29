// Fixed written-measure selections, independent of Auth, Practice and export order.
function activity(id, branch, category, firstMeasure, lastMeasure, landingMeasure) {
  const slow = branch === "slow";
  const bars = firstMeasure === lastMeasure ? `Bar ${firstMeasure}` : `Bars ${firstMeasure}–${lastMeasure}`;
  return Object.freeze({
    id, branch, category, firstMeasure, lastMeasure, landingMeasure,
    pieceSlug: slow ? "bach-bwv-779-invention-no-8" : "mozart-k545-1-allegro",
    pieceLabel: slow ? "Bach — Invention No. 8, BWV 779" : "Mozart — K.545, I. Allegro",
    sectionLabel: landingMeasure === null
      ? `${bars}, including the whole final bar ${lastMeasure}`
      : `${bars}, landing on bar ${landingMeasure}`,
    measures: Object.freeze(Array.from({ length: lastMeasure - firstMeasure + 1 }, (_, i) => firstMeasure + i)),
  });
}

export const SLOW_ACTIVITIES = Object.freeze([
  activity("bach-bwv779-slow-1-11", "slow", null, 1, 11, 12),
  activity("bach-bwv779-slow-12-25", "slow", null, 12, 25, 26),
  activity("bach-bwv779-slow-26-34", "slow", null, 26, 34, null),
]);

export const TECHNICAL_CATEGORIES = Object.freeze([
  { id: "alberti-bass", label: "Alberti Bass", ranges: [[1, 4, 5], [22, 25, 26]] },
  { id: "trills", label: "Trills", ranges: [[13, 17, 18]] },
  { id: "scales", label: "Scales", ranges: [[5, 10, 11]] },
  { id: "arpeggios", label: "Arpeggios", ranges: [[11, 11, 12], [18, 20, 21]] },
].map(({ id, label, ranges }) => Object.freeze({
  id, label,
  activities: Object.freeze(ranges.map(([first, last, landing]) =>
    activity(`mozart-k545-${id}-${first}-${last}`, "technical", id, first, last, landing))),
})));

export const WARM_UP_ACTIVITIES = Object.freeze([
  ...SLOW_ACTIVITIES, ...TECHNICAL_CATEGORIES.flatMap((category) => category.activities),
]);
const activitiesById = new Map(WARM_UP_ACTIVITIES.map((item) => [item.id, item]));

export function getWarmUpActivity(id) {
  const result = activitiesById.get(id);
  if (!result) throw new RangeError("Unknown Warm Up activity");
  return result;
}

export function validateWarmUpOrigin(origin) {
  if (origin !== "public" && origin !== "student") throw new RangeError("Unknown Warm Up origin");
  return origin;
}

// Only fixed activity IDs and origin tokens cross into a later activity host.
export function warmUpLaunch(activityId, origin) {
  getWarmUpActivity(activityId);
  return Object.freeze({ activityId, origin: validateWarmUpOrigin(origin) });
}
