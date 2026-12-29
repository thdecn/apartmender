// Refresh authority at every start. A durable offline visit can use the
// generation last verified for this signed-in Student on this page.
export const practiceAccessLost = outcome => ["account_denied", "unauthenticated", "identity_changed", "password_completion_required"].includes(outcome);

export function stillAssigned(assignments, slot) {
  return assignments.some(item => item.assignmentId === slot.assignmentId
    && item.instructionId === slot.instructionId && (!item.instructionId || item.position === slot.position));
}

export async function readUntilCancelled(signal, read) {
  if (!signal) return read();
  const cancelled = {outcome:'cancelled'};
  if (signal.aborted) return cancelled;
  let cancel;
  const departure = new Promise(resolve => { cancel = () => resolve(cancelled); });
  signal.addEventListener('abort',cancel,{once:true});
  try {
    return await Promise.race([read(),departure]);
  } finally { signal.removeEventListener('abort',cancel); }
}

export function createPracticeStart({ readAssignments, readGeneration,
  initialGeneration, durable }) {
  let currentGeneration = initialGeneration;

  return (selected, signal) => readUntilCancelled(signal, () => authorize(selected,signal));

  async function authorize(selected, signal) {
    const slot = typeof selected === "string" ? {assignmentId:selected} : selected;
    const assignments = await readAssignments(signal);
    if (signal?.aborted) return {outcome:'cancelled'};
    if (practiceAccessLost(assignments.outcome)) return { outcome: assignments.outcome };
    if (assignments.outcome === "assignments_loaded"
      && !stillAssigned(assignments.assignments, slot)) {
      return { outcome: "archived", ...(typeof selected === "string" ? {} : {assignments:assignments.assignments}) };
    }

    const generation = await readGeneration(signal);
    if (signal?.aborted) return {outcome:'cancelled'};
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
  }
}
