import { isUuid } from '../teacher/teacher-practice.js';

export function decodeStudentSlots(data) {
  if (data?.contractVersion !== 1 || data.outcome !== "plan" || typeof data.revision !== "string" ||
      !data.revision || !Array.isArray(data.slots) || data.slots.length !== 3) return null;
  const assignments = [];
  for (const [index, slot] of data.slots.entries()) {
    if (slot === null) continue;
    if (!isUuid(slot?.assignmentId) || !isUuid(slot.instructionId) || typeof slot.slug !== "string" ||
        !slot.slug || !["together","left","right"].includes(slot.hands)) return null;
    const {firstBar, lastBar} = slot;
    if (!(firstBar === null && lastBar === null) && !(Number.isSafeInteger(firstBar) && firstBar >= 0 &&
        Number.isSafeInteger(lastBar) && lastBar >= firstBar)) return null;
    assignments.push({...slot, position:index + 1});
  }
  return {outcome:"assignments_loaded", assignments};
}
