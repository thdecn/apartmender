// Refresh authority at every start. A durable offline visit can use the
// generation last verified for this signed-in Student on this page.
export const practiceAccessLost = outcome => ["account_denied", "unauthenticated", "identity_changed", "password_completion_required"].includes(outcome);

export function createPracticeStart({ readAssignments, readGeneration,
  initialGeneration, durable }) {
  let currentGeneration = initialGeneration;

  return async selected => {
    const slot = typeof selected === "string" ? {assignmentId:selected} : selected;
    const assignments = await readAssignments();
    if (practiceAccessLost(assignments.outcome)) return { outcome: assignments.outcome };
    if (assignments.outcome === "assignments_loaded"
      && !assignments.assignments.some((item) => item.assignmentId === slot.assignmentId
        && item.instructionId === slot.instructionId && (!item.instructionId || item.position === slot.position))) {
      return { outcome: "archived", ...(typeof selected === "string" ? {} : {assignments:assignments.assignments}) };
    }

    const generation = await readGeneration();
    if (practiceAccessLost(generation.outcome)) return { outcome: generation.outcome };
    if (generation.outcome === "generation_loaded") {
      currentGeneration = generation.credentialGeneration;
      if (assignments.outcome === "assignments_loaded") {
        return { outcome: "ready", credentialGeneration: currentGeneration };
      }
    }
    if (durable && assignments.outcome === "practice_unavailable"
      && generation.outcome === "practice_unavailable") {
      return { outcome: "ready", credentialGeneration: currentGeneration };
    }
    return { outcome: "unavailable" };
  };
}
